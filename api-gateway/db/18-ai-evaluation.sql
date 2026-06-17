-- =============================================================
-- 18 – AI Interview Evaluation
-- =============================================================

CREATE TABLE IF NOT EXISTS ai_interview_scores (
  interview_id         UUID PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  communication_score  NUMERIC(5,2),
  technical_score      NUMERIC(5,2),
  confidence_score     NUMERIC(5,2),
  overall_score        NUMERIC(5,2),
  model_version        VARCHAR(50),
  scored_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_interview_summary (
  interview_id    UUID PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  summary_text    TEXT,
  strengths       JSONB DEFAULT '[]',
  weaknesses      JSONB DEFAULT '[]',
  recommendation  VARCHAR(20) CHECK (recommendation IN ('strong_hire','hire','hold','reject')),
  generated_at    TIMESTAMPTZ DEFAULT NOW()
);
