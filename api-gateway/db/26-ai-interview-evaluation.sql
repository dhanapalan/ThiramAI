-- 26-ai-interview-evaluation.sql
-- Adds tables for AI interview evaluation results

CREATE TABLE IF NOT EXISTS ai_interview_scores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_session_id UUID NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    communication_score NUMERIC(4,2) NOT NULL,
    technical_score NUMERIC(4,2) NOT NULL,
    confidence_score NUMERIC(4,2) NOT NULL,
    problem_solving_score NUMERIC(4,2) NOT NULL,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    details JSONB
);

CREATE TABLE IF NOT EXISTS ai_interview_summary (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_session_id UUID NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    overall_score NUMERIC(4,2) NOT NULL,
    summary_text TEXT,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    details JSONB
);
