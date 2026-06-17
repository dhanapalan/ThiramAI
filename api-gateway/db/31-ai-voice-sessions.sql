-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 5: AI Voice Interview Session Storage
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TYPE ai_session_status AS ENUM ('generating', 'active', 'paused', 'completed', 'abandoned');

-- Server-side AI interview session. Persists question bank + every answer so:
-- 1. Session survives page refresh / network drop
-- 2. Recruiters can replay the session
-- 3. Automated scoring pipeline can use the stored answers
CREATE TABLE IF NOT EXISTS ai_voice_sessions (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id        UUID         REFERENCES interviews(id) ON DELETE SET NULL,
    candidate_id        UUID         NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    job_id              UUID         NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    company_id          UUID         NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    room_id             VARCHAR(120),  -- Socket.IO room for recruiter observation

    -- Claude-generated question bank (full Question objects)
    questions           JSONB        NOT NULL DEFAULT '[]',
    opening_text        TEXT,
    closing_text        TEXT,
    current_index       INT          NOT NULL DEFAULT 0,
    max_questions       INT          NOT NULL DEFAULT 7,

    -- One entry per answered question:
    -- { question, answer, category, technical, communication, confidence, depth,
    --   feedback, answer_quality, follow_up_used, answered_at }
    answers             JSONB        NOT NULL DEFAULT '[]',

    -- Running averages (updated after each answer)
    avg_technical       NUMERIC(5,2) DEFAULT 0,
    avg_communication   NUMERIC(5,2) DEFAULT 0,
    avg_confidence      NUMERIC(5,2) DEFAULT 0,

    -- Final report (populated when status = 'completed')
    report              JSONB,

    status              ai_session_status NOT NULL DEFAULT 'generating',

    -- Snapshot of proctoring event counts (set on finish)
    proctoring_flags    JSONB        NOT NULL DEFAULT '{}',

    started_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_sessions_candidate  ON ai_voice_sessions (candidate_id);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_interview  ON ai_voice_sessions (interview_id);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_job        ON ai_voice_sessions (job_id);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_status     ON ai_voice_sessions (status);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_room       ON ai_voice_sessions (room_id) WHERE room_id IS NOT NULL;

COMMENT ON TABLE ai_voice_sessions IS
    'Server-side AI voice interview session. Stores the full question bank (Claude-generated) '
    'and every answer with per-turn scores. Supports session resume and recruiter live observation.';
