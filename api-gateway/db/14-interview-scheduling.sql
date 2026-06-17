-- =============================================================
-- 14 – Interview Scheduling (panels & feedback)
-- =============================================================
-- NOTE: The basic `interviews` table is created by
--       interview-service/db/init.sql (loaded as 08-init.sql).
--       Here we extend it with proper FKs and add panel/feedback tables.

-- Add structured columns to the existing interviews table
ALTER TABLE interviews
  ADD COLUMN IF NOT EXISTS job_id          UUID,
  ADD COLUMN IF NOT EXISTS candidate_id    UUID,
  ADD COLUMN IF NOT EXISTS company_id      UUID,
  ADD COLUMN IF NOT EXISTS duration        INT DEFAULT 60,
  ADD COLUMN IF NOT EXISTS interview_type  VARCHAR(50) DEFAULT 'video',
  ADD COLUMN IF NOT EXISTS created_by      UUID,
  ADD COLUMN IF NOT EXISTS updated_at      TIMESTAMPTZ DEFAULT NOW();

-- Interview panel members
CREATE TABLE IF NOT EXISTS interview_panels (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id    UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  interviewer_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            VARCHAR(50) DEFAULT 'interviewer',
  is_lead         BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (interview_id, interviewer_id)
);

CREATE INDEX IF NOT EXISTS idx_interview_panels_interview ON interview_panels(interview_id);
CREATE INDEX IF NOT EXISTS idx_interview_panels_user      ON interview_panels(interviewer_id);

-- Feedback submitted per interviewer per interview
CREATE TABLE IF NOT EXISTS interview_feedback (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id           UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  interviewer_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  technical_score        NUMERIC(3,1) CHECK (technical_score BETWEEN 0 AND 10),
  communication_score    NUMERIC(3,1) CHECK (communication_score BETWEEN 0 AND 10),
  problem_solving_score  NUMERIC(3,1) CHECK (problem_solving_score BETWEEN 0 AND 10),
  recommendation         VARCHAR(20) CHECK (recommendation IN ('strong_hire','hire','hold','reject')),
  comments               TEXT,
  submitted_at           TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (interview_id, interviewer_id)
);

CREATE INDEX IF NOT EXISTS idx_interview_feedback_interview ON interview_feedback(interview_id);
