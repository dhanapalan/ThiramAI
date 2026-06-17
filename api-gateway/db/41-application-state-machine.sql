-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 41: Application State Machine
-- Expands the application_status lifecycle and enforces valid transitions.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Extend application_status enum with granular states
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'parsed'               AFTER 'applied';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'scored'               AFTER 'parsed';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'shortlisted'          AFTER 'scored';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'interview_scheduled'  AFTER 'shortlisted';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'interview_completed'  AFTER 'interview_scheduled';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'under_review'         AFTER 'interview_completed';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'selected'             AFTER 'under_review';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'offer_released'       AFTER 'selected';
ALTER TYPE application_status ADD VALUE IF NOT EXISTS 'offer_accepted'       AFTER 'offer_released';

-- 2. Allowed state transitions table (the state machine rulebook)
CREATE TABLE IF NOT EXISTS application_status_transitions (
  id              UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  from_status     TEXT    NOT NULL,   -- VARCHAR instead of enum so we can freely insert
  to_status       TEXT    NOT NULL,
  requires_role   VARCHAR(50),        -- NULL = any role; 'recruiter', 'admin', etc.
  requires_note   BOOLEAN NOT NULL DEFAULT FALSE,
  is_auto         BOOLEAN NOT NULL DEFAULT FALSE, -- triggered by system (AI scoring, etc.)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_status, to_status)
);

INSERT INTO application_status_transitions (from_status, to_status, requires_role, requires_note, is_auto) VALUES
  -- ── Automated AI pipeline ──────────────────────────────────────────────────
  ('applied',              'parsed',               NULL,        FALSE, TRUE),
  ('parsed',               'scored',               NULL,        FALSE, TRUE),
  ('scored',               'shortlisted',          NULL,        FALSE, TRUE),
  ('scored',               'rejected',             NULL,        FALSE, TRUE),

  -- ── Scheduling ────────────────────────────────────────────────────────────
  ('shortlisted',          'interview_scheduled',  NULL,        FALSE, FALSE),
  ('interview_scheduled',  'interview_scheduled',  'recruiter', TRUE,  FALSE), -- reschedule
  ('interview_scheduled',  'interview_completed',  NULL,        FALSE, TRUE),

  -- ── Post-interview ────────────────────────────────────────────────────────
  ('interview_completed',  'under_review',         NULL,        FALSE, TRUE),
  ('under_review',         'selected',             'recruiter', FALSE, FALSE),
  ('under_review',         'rejected',             'recruiter', TRUE,  FALSE),

  -- ── Offer ─────────────────────────────────────────────────────────────────
  ('selected',             'offer_released',       'recruiter', FALSE, FALSE),
  ('selected',             'rejected',             'recruiter', TRUE,  FALSE),
  ('offer_released',       'offer_accepted',       NULL,        FALSE, FALSE),
  ('offer_released',       'rejected',             NULL,        FALSE, FALSE), -- declined

  -- ── Recruiter manual overrides ────────────────────────────────────────────
  ('shortlisted',          'rejected',             'recruiter', TRUE,  FALSE),
  ('screening',            'shortlisted',          'recruiter', FALSE, FALSE),
  ('screening',            'rejected',             'recruiter', TRUE,  FALSE),
  ('interviewing',         'under_review',         'recruiter', FALSE, FALSE),
  ('interviewing',         'rejected',             'recruiter', TRUE,  FALSE),

  -- ── Legacy status support (keep backward compat) ──────────────────────────
  ('applied',              'screening',            NULL,        FALSE, FALSE),
  ('screening',            'interviewing',         NULL,        FALSE, FALSE),
  ('interviewing',         'offered',              'recruiter', FALSE, FALSE),
  ('offered',              'hired',                NULL,        FALSE, FALSE),
  ('offered',              'rejected',             NULL,        FALSE, FALSE),
  ('applied',              'withdrawn',            NULL,        FALSE, FALSE),
  ('screening',            'withdrawn',            NULL,        FALSE, FALSE),
  ('interviewing',         'withdrawn',            NULL,        FALSE, FALSE),
  ('shortlisted',          'withdrawn',            NULL,        FALSE, FALSE)
ON CONFLICT (from_status, to_status) DO NOTHING;

-- 3. Extra columns on applications for state machine bookkeeping
ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS current_stage_order  INT          DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_status_note      TEXT,
  ADD COLUMN IF NOT EXISTS last_status_by        UUID         REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS last_status_at        TIMESTAMPTZ  DEFAULT NOW();

-- 4. Validation function — raises if the transition is not in the allowlist
CREATE OR REPLACE FUNCTION validate_application_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status::TEXT = OLD.status::TEXT THEN
    RETURN NEW;  -- same-state update is always OK
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM application_status_transitions
    WHERE from_status = OLD.status::TEXT
      AND to_status   = NEW.status::TEXT
  ) THEN
    RAISE EXCEPTION
      'Invalid application status transition: "%" → "%" is not a permitted workflow step.',
      OLD.status, NEW.status;
  END IF;

  NEW.last_status_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_validate_application_transition ON applications;
CREATE TRIGGER trg_validate_application_transition
  BEFORE UPDATE OF status ON applications
  FOR EACH ROW EXECUTE FUNCTION validate_application_transition();
