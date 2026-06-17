-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 44: Question Banks
-- Per-company / per-job pools of interview questions that can be linked to
-- any interview_stage_config (ai_interview or manual_interview stage).
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Question difficulty enum (reuse difficulty_level if exists, else create)
DO $$ BEGIN
  CREATE TYPE question_difficulty AS ENUM ('easy', 'medium', 'hard');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Question category enum
DO $$ BEGIN
  CREATE TYPE question_category AS ENUM (
    'technical', 'behavioral', 'situational', 'domain', 'culture_fit', 'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Question banks (named pools, scoped to company + optionally a job)
CREATE TABLE IF NOT EXISTS question_banks (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   UUID         NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  job_id       UUID         REFERENCES jobs(id) ON DELETE SET NULL,  -- NULL = company-wide
  name         VARCHAR(200) NOT NULL,
  description  TEXT,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by   UUID         REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qb_company ON question_banks(company_id);
CREATE INDEX IF NOT EXISTS idx_qb_job     ON question_banks(job_id) WHERE job_id IS NOT NULL;

-- 4. Questions inside a bank
CREATE TABLE IF NOT EXISTS question_bank_items (
  id            UUID              PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id       UUID              NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
  question_text TEXT              NOT NULL,
  category      question_category NOT NULL DEFAULT 'technical',
  difficulty    question_difficulty NOT NULL DEFAULT 'medium',
  expected_answer TEXT,                          -- model/ideal answer for AI scoring calibration
  follow_up     TEXT,                            -- optional follow-up probe
  time_limit_s  INT               NOT NULL DEFAULT 120,  -- seconds candidate has to answer
  score_weight  NUMERIC(5,2)      NOT NULL DEFAULT 1.0,  -- relative weight within the bank
  tags          TEXT[]            NOT NULL DEFAULT '{}',
  is_active     BOOLEAN           NOT NULL DEFAULT TRUE,
  created_by    UUID              REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ       NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qbi_bank       ON question_bank_items(bank_id);
CREATE INDEX IF NOT EXISTS idx_qbi_category   ON question_bank_items(category);
CREATE INDEX IF NOT EXISTS idx_qbi_difficulty ON question_bank_items(difficulty);
CREATE INDEX IF NOT EXISTS idx_qbi_active     ON question_bank_items(bank_id, is_active);

-- 5. Wire FK: question_bank_id on interview_stage_configs now references question_banks
ALTER TABLE interview_stage_configs
  ADD CONSTRAINT fk_stage_config_question_bank
    FOREIGN KEY (question_bank_id) REFERENCES question_banks(id) ON DELETE SET NULL;
