-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 42: Multi-Stage Interview Configuration & Retry Tracking
-- Enables per-job, ordered interview stages (Screening → Technical → Managerial
-- → HR → Offer), each with its own question bank, scoring weights, pass
-- threshold, and attempt limits.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Interview stage type enum
DO $$ BEGIN
  CREATE TYPE interview_stage_type AS ENUM (
    'ai_interview',
    'coding_assessment',
    'manual_interview',
    'hr_round',
    'document_check'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Per-job interview stage configurations
CREATE TABLE IF NOT EXISTS interview_stage_configs (
  id                      UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id                  UUID                 NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  stage_order             INT                  NOT NULL,       -- 1 = first round
  stage_name              VARCHAR(100)         NOT NULL,       -- 'Screening', 'Technical', etc.
  stage_type              interview_stage_type NOT NULL DEFAULT 'ai_interview',

  -- ── Linking ───────────────────────────────────────────────────────────────
  question_bank_id        UUID,                                -- future: question_banks(id)
  coding_test_id          UUID,                                -- FK added below once coding_tests exists

  -- ── Scoring ───────────────────────────────────────────────────────────────
  -- All active stages for a job should have weightages summing to 100
  weightage               NUMERIC(5,2)         NOT NULL DEFAULT 100.0,
  pass_threshold          NUMERIC(5,2)         NOT NULL DEFAULT 60.0,  -- 0–100

  -- Dimension weights for this stage: {"technical":40,"communication":30,"confidence":30}
  dimension_weights       JSONB                NOT NULL DEFAULT '{"technical":40,"communication":30,"confidence":30}',

  -- ── Attempt / schedule control ────────────────────────────────────────────
  max_attempts            INT                  NOT NULL DEFAULT 2,
  reschedule_window_hours INT                  NOT NULL DEFAULT 24,  -- hours before cutoff

  -- ── Behaviour ─────────────────────────────────────────────────────────────
  auto_advance            BOOLEAN              NOT NULL DEFAULT FALSE, -- skip recruiter approval if pass_threshold met
  requires_approval       BOOLEAN              NOT NULL DEFAULT TRUE,  -- recruiter must confirm advancement
  duration_mins           INT                  NOT NULL DEFAULT 30,
  instructions            TEXT,                                -- shown to candidate before this stage

  -- ── Audit ─────────────────────────────────────────────────────────────────
  is_active               BOOLEAN              NOT NULL DEFAULT TRUE,
  created_by              UUID                 REFERENCES users(id),
  created_at              TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ          NOT NULL DEFAULT NOW(),

  UNIQUE (job_id, stage_order)
);

CREATE INDEX IF NOT EXISTS idx_stage_configs_job    ON interview_stage_configs(job_id);
CREATE INDEX IF NOT EXISTS idx_stage_configs_active ON interview_stage_configs(job_id, is_active);

-- 3. Per-application stage progress tracker
--    One row per (application, stage, attempt).  Tracks which round the
--    candidate is on and the outcome of each attempt.
CREATE TABLE IF NOT EXISTS application_stage_progress (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID         NOT NULL REFERENCES applications(id)         ON DELETE CASCADE,
  stage_config_id UUID         NOT NULL REFERENCES interview_stage_configs(id),
  status          VARCHAR(30)  NOT NULL DEFAULT 'pending',
  -- 'pending' | 'invited' | 'scheduled' | 'in_progress'
  -- | 'completed' | 'passed' | 'failed' | 'skipped'
  attempt_number  INT          NOT NULL DEFAULT 1,
  score           NUMERIC(5,2),
  dimension_scores JSONB,       -- {"technical":72,"communication":85,"confidence":68}
  passed          BOOLEAN,
  invited_at      TIMESTAMPTZ,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  UNIQUE (application_id, stage_config_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_stage_progress_app   ON application_stage_progress(application_id);
CREATE INDEX IF NOT EXISTS idx_stage_progress_stage ON application_stage_progress(stage_config_id);

-- 4. Extend ai_interview_invitations for retry / reschedule tracking
ALTER TABLE ai_interview_invitations
  ADD COLUMN IF NOT EXISTS stage_config_id      UUID         REFERENCES interview_stage_configs(id),
  ADD COLUMN IF NOT EXISTS attempt_number       INT          NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS max_attempts         INT          NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS reschedule_count     INT          NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rescheduled_from     UUID         REFERENCES ai_interview_invitations(id),
  ADD COLUMN IF NOT EXISTS reschedule_reason    TEXT,
  ADD COLUMN IF NOT EXISTS ip_address           VARCHAR(45),
  ADD COLUMN IF NOT EXISTS device_fingerprint   VARCHAR(255);

-- 5. Scoring normalization & AI hallucination guard
CREATE TABLE IF NOT EXISTS scoring_normalization_rules (
  id                    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id            UUID         REFERENCES companies(id),
  job_id                UUID         REFERENCES jobs(id),
  stage_config_id       UUID         REFERENCES interview_stage_configs(id),

  -- ── Normalisation bounds ──────────────────────────────────────────────────
  raw_min               NUMERIC(5,2) NOT NULL DEFAULT 0,
  raw_max               NUMERIC(5,2) NOT NULL DEFAULT 100,
  normalized_min        NUMERIC(5,2) NOT NULL DEFAULT 0,
  normalized_max        NUMERIC(5,2) NOT NULL DEFAULT 100,

  -- ── Confidence gating ─────────────────────────────────────────────────────
  -- Scores outside [confidence_low, confidence_high] are flagged for human review
  confidence_low_bound  NUMERIC(5,2) NOT NULL DEFAULT 30,
  confidence_high_bound NUMERIC(5,2) NOT NULL DEFAULT 90,

  -- ── Hallucination guard ───────────────────────────────────────────────────
  -- If two model runs for the same response differ by more than this, flag it
  max_score_variance    NUMERIC(5,2) NOT NULL DEFAULT 15.0,

  -- ── Optional dimension weight override ───────────────────────────────────
  dimension_weights     JSONB,       -- overrides stage_config.dimension_weights if set

  -- ── Ground truth anchors (calibration examples) ──────────────────────────
  -- Array of: {"question":"...", "ideal_answer":"...", "expected_score": 85}
  ground_truth_anchors  JSONB        NOT NULL DEFAULT '[]',

  -- ── Prompt constraints (injected into AI scoring prompt) ─────────────────
  -- {"max_score_per_wrong_answer": 40, "require_justification": true}
  prompt_constraints    JSONB        NOT NULL DEFAULT '{}',

  created_by            UUID         REFERENCES users(id),
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_norm_rules_job   ON scoring_normalization_rules(job_id);
CREATE INDEX IF NOT EXISTS idx_norm_rules_stage ON scoring_normalization_rules(stage_config_id);
