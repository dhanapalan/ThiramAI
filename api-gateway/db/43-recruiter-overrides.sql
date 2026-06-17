-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 43: Recruiter Manual Override, Notes & Score Governance
-- AI should assist, not control.  Recruiters can override any AI score or
-- decision with a mandatory justification note, fully audited.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Override decision enum
DO $$ BEGIN
  CREATE TYPE override_decision AS ENUM ('shortlist', 'reject', 'hold', 'advance');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Recruiter score & decision overrides
CREATE TABLE IF NOT EXISTS recruiter_score_overrides (
  id                UUID              PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id    UUID              NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  stage_config_id   UUID              REFERENCES interview_stage_configs(id),

  -- ── What was changed ─────────────────────────────────────────────────────
  original_score    NUMERIC(5,2),                -- AI's computed overall_score
  override_score    NUMERIC(5,2),                -- recruiter's score (NULL = decision-only)
  original_decision VARCHAR(30),                 -- AI's recommendation ('strong_hire', etc.)
  override_decision override_decision NOT NULL,  -- recruiter's final call

  -- ── Justification (mandatory) ─────────────────────────────────────────────
  notes             TEXT              NOT NULL,

  -- ── State ─────────────────────────────────────────────────────────────────
  is_active         BOOLEAN           NOT NULL DEFAULT TRUE,  -- only one active per application

  -- ── Audit ─────────────────────────────────────────────────────────────────
  overridden_by     UUID              NOT NULL REFERENCES users(id),
  overridden_at     TIMESTAMPTZ       NOT NULL DEFAULT NOW(),

  -- Optional second-level approval (e.g. manager must confirm rejection)
  reviewed_by       UUID              REFERENCES users(id),
  reviewed_at       TIMESTAMPTZ,
  review_status     VARCHAR(20)                  -- 'pending_review', 'approved', 'rejected'
);

CREATE INDEX IF NOT EXISTS idx_overrides_application ON recruiter_score_overrides(application_id);
CREATE INDEX IF NOT EXISTS idx_overrides_by          ON recruiter_score_overrides(overridden_by);
CREATE INDEX IF NOT EXISTS idx_overrides_active      ON recruiter_score_overrides(application_id, is_active);

-- 3. Mark candidate_job_scores when overridden
ALTER TABLE candidate_job_scores
  ADD COLUMN IF NOT EXISTS is_overridden   BOOLEAN      NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS override_id     UUID         REFERENCES recruiter_score_overrides(id),
  ADD COLUMN IF NOT EXISTS effective_score NUMERIC(5,2);   -- final score after any override

-- Backfill: effective_score = overall_score for existing rows
UPDATE candidate_job_scores
SET effective_score = overall_score
WHERE effective_score IS NULL;

-- 4. Trigger: when an override is inserted, deactivate prior overrides
--    and propagate effective_score + is_overridden to candidate_job_scores
CREATE OR REPLACE FUNCTION apply_score_override()
RETURNS TRIGGER AS $$
BEGIN
  -- Deactivate any previous active override for this application
  UPDATE recruiter_score_overrides
  SET    is_active = FALSE
  WHERE  application_id = NEW.application_id
    AND  id <> NEW.id;

  -- Update the corresponding scoring row
  UPDATE candidate_job_scores cjs
  SET    is_overridden   = TRUE,
         override_id     = NEW.id,
         effective_score = COALESCE(NEW.override_score, cjs.overall_score)
  FROM   applications a
  WHERE  a.id          = NEW.application_id
    AND  cjs.candidate_id = a.candidate_id
    AND  cjs.job_id    = a.job_id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_apply_score_override ON recruiter_score_overrides;
CREATE TRIGGER trg_apply_score_override
  AFTER INSERT ON recruiter_score_overrides
  FOR EACH ROW EXECUTE FUNCTION apply_score_override();

-- 5. Application notes (recruiter timeline comments, separate from overrides)
CREATE TABLE IF NOT EXISTS application_notes (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID         NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  stage_config_id UUID         REFERENCES interview_stage_configs(id),  -- optional: stage context
  note            TEXT         NOT NULL,
  is_private      BOOLEAN      NOT NULL DEFAULT TRUE,  -- visible only to recruiter team
  created_by      UUID         NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_notes_application ON application_notes(application_id);
CREATE INDEX IF NOT EXISTS idx_app_notes_author      ON application_notes(created_by);

-- 6. Score flags — AI scores that fall outside confidence bounds are flagged here
--    for recruiter attention before any automated advancement
CREATE TABLE IF NOT EXISTS score_confidence_flags (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id   UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  stage_config_id  UUID        REFERENCES interview_stage_configs(id),
  score            NUMERIC(5,2) NOT NULL,
  flag_reason      VARCHAR(100) NOT NULL,  -- 'below_confidence_low', 'above_confidence_high', 'high_variance'
  variance         NUMERIC(5,2),           -- populated for high_variance flags
  resolved         BOOLEAN     NOT NULL DEFAULT FALSE,
  resolved_by      UUID        REFERENCES users(id),
  resolved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_score_flags_app      ON score_confidence_flags(application_id);
CREATE INDEX IF NOT EXISTS idx_score_flags_resolved ON score_confidence_flags(resolved);
