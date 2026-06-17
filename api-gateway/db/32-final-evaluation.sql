-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 6: AI Evaluation Engine — Composite scoring + recommendation storage
-- ─────────────────────────────────────────────────────────────────────────────

-- One final evaluation per candidate+job.
-- Combines: resume match (Phase 2) + interview performance (Phase 5)
-- into a single composite score and Claude recommendation.
CREATE TABLE IF NOT EXISTS candidate_final_evaluations (
    id                      UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id            UUID         NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    job_id                  UUID         NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    application_id          UUID         REFERENCES applications(id) ON DELETE SET NULL,
    interview_id            UUID         REFERENCES interviews(id) ON DELETE SET NULL,
    ai_session_id           UUID         REFERENCES ai_voice_sessions(id) ON DELETE SET NULL,

    -- Component scores
    resume_score            NUMERIC(5,2) NOT NULL DEFAULT 0,
    interview_score         NUMERIC(5,2) NOT NULL DEFAULT 0,
    technical_score         NUMERIC(5,2),
    communication_score     NUMERIC(5,2),
    confidence_score        NUMERIC(5,2),

    -- Answer evaluation averages {correctness, depth, clarity}
    answer_evaluation       JSONB        NOT NULL DEFAULT '{}',

    -- Composite weights and final
    resume_weight           NUMERIC(3,2) NOT NULL DEFAULT 0.40,
    interview_weight        NUMERIC(3,2) NOT NULL DEFAULT 0.60,
    final_score             NUMERIC(5,2) NOT NULL DEFAULT 0,

    -- Claude recommendation
    recommendation          VARCHAR(20)  NOT NULL DEFAULT 'hold'
        CHECK (recommendation IN ('hire', 'hold', 'reject')),
    recommendation_label    VARCHAR(30),   -- "Strong Hire", "Hire", "Hold", "Reject", "Strong Reject"
    reasoning               TEXT,          -- Claude's full rationale paragraph
    strengths               JSONB        NOT NULL DEFAULT '[]',
    concerns                JSONB        NOT NULL DEFAULT '[]',
    suggested_next_step     TEXT,

    -- Proctoring summary that influenced recommendation
    proctoring_flags        JSONB        NOT NULL DEFAULT '{}',

    -- Recruiter manual override (replaces Claude recommendation)
    overridden_by           UUID         REFERENCES users(id) ON DELETE SET NULL,
    overridden_at           TIMESTAMPTZ,
    override_reason         TEXT,
    override_recommendation VARCHAR(20)  CHECK (override_recommendation IN ('hire','hold','reject')),

    evaluated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    UNIQUE (candidate_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_cfe_candidate ON candidate_final_evaluations (candidate_id);
CREATE INDEX IF NOT EXISTS idx_cfe_job       ON candidate_final_evaluations (job_id);
CREATE INDEX IF NOT EXISTS idx_cfe_rec       ON candidate_final_evaluations (recommendation);
CREATE INDEX IF NOT EXISTS idx_cfe_score     ON candidate_final_evaluations (final_score DESC);
CREATE INDEX IF NOT EXISTS idx_cfe_app       ON candidate_final_evaluations (application_id);

COMMENT ON TABLE candidate_final_evaluations IS
    'Final composite evaluation per candidate-job. Merges resume match score (Phase 2) '
    'with AI voice interview scores (Phase 5) and a Claude-generated Hire/Hold/Reject recommendation.';

-- Per-answer breakdown (recruiter drill-down view)
CREATE TABLE IF NOT EXISTS answer_evaluations (
    id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    final_eval_id   UUID         NOT NULL REFERENCES candidate_final_evaluations(id) ON DELETE CASCADE,
    ai_session_id   UUID         REFERENCES ai_voice_sessions(id) ON DELETE SET NULL,
    question_index  INT          NOT NULL,
    question_text   TEXT         NOT NULL,
    answer_text     TEXT         NOT NULL,
    category        VARCHAR(30),            -- technical | behavioral | situational | cultural

    -- Three evaluation dimensions (0–100)
    correctness     NUMERIC(5,2) NOT NULL DEFAULT 0,
    depth           NUMERIC(5,2) NOT NULL DEFAULT 0,
    clarity         NUMERIC(5,2) NOT NULL DEFAULT 0,
    overall         NUMERIC(5,2) NOT NULL DEFAULT 0,

    feedback        TEXT,
    red_flags       JSONB        NOT NULL DEFAULT '[]',
    evaluated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ans_eval_final   ON answer_evaluations (final_eval_id);
CREATE INDEX IF NOT EXISTS idx_ans_eval_session ON answer_evaluations (ai_session_id);

COMMENT ON TABLE answer_evaluations IS
    'Per-answer evaluation with correctness, depth, and clarity scores. '
    'Linked to candidate_final_evaluations for recruiter drill-down.';
