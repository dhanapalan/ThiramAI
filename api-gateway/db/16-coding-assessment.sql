-- =============================================================
-- 16 – Coding Assessment
-- =============================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'difficulty_level') THEN
    CREATE TYPE difficulty_level AS ENUM ('easy', 'medium', 'hard');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS coding_tests (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      UUID REFERENCES jobs(id) ON DELETE SET NULL,
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       VARCHAR(300) NOT NULL,
  description TEXT,
  time_limit  INT NOT NULL DEFAULT 3600,    -- seconds
  is_active   BOOLEAN DEFAULT TRUE,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coding_tests_company ON coding_tests(company_id);
CREATE INDEX IF NOT EXISTS idx_coding_tests_job     ON coding_tests(job_id);

CREATE TABLE IF NOT EXISTS coding_questions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id           UUID NOT NULL REFERENCES coding_tests(id) ON DELETE CASCADE,
  problem_statement TEXT NOT NULL,
  difficulty        difficulty_level DEFAULT 'medium',
  language_support  TEXT[] DEFAULT ARRAY['python','javascript','java','cpp'],
  starter_code      JSONB DEFAULT '{}',
  test_cases        JSONB DEFAULT '[]',
  max_score         INT DEFAULT 100,
  position          INT DEFAULT 0,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coding_questions_test ON coding_questions(test_id);

CREATE TABLE IF NOT EXISTS coding_submissions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id    UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  question_id     UUID NOT NULL REFERENCES coding_questions(id) ON DELETE CASCADE,
  code            TEXT NOT NULL,
  language        VARCHAR(30) NOT NULL,
  execution_time  INT,               -- milliseconds
  memory_used     INT,               -- KB
  test_results    JSONB DEFAULT '[]',
  score           NUMERIC(5,2),
  submitted_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coding_subs_candidate ON coding_submissions(candidate_id);
CREATE INDEX IF NOT EXISTS idx_coding_subs_question  ON coding_submissions(question_id);
