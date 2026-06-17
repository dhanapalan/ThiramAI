-- =============================================================
-- 13 – AI Matching & Candidate Scoring
-- =============================================================

CREATE TABLE IF NOT EXISTS candidate_job_scores (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id      UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id            UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  skill_score       NUMERIC(5,2) DEFAULT 0,
  experience_score  NUMERIC(5,2) DEFAULT 0,
  location_score    NUMERIC(5,2) DEFAULT 0,
  salary_score      NUMERIC(5,2) DEFAULT 0,
  overall_score     NUMERIC(5,2) DEFAULT 0,
  model_version     VARCHAR(50),
  scored_at         TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (candidate_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_cjs_candidate ON candidate_job_scores(candidate_id);
CREATE INDEX IF NOT EXISTS idx_cjs_job       ON candidate_job_scores(job_id);
CREATE INDEX IF NOT EXISTS idx_cjs_overall   ON candidate_job_scores(overall_score DESC);

CREATE TABLE IF NOT EXISTS candidate_rankings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id        UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  rank          INT NOT NULL,
  score         NUMERIC(5,2) NOT NULL,
  ranked_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (job_id, candidate_id)
);

CREATE INDEX IF NOT EXISTS idx_cr_job  ON candidate_rankings(job_id, rank);
