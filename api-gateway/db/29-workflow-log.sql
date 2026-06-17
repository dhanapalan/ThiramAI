-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 3: Automation Workflow Engine — Schema
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Workflow execution log — every automated action is recorded
CREATE TABLE IF NOT EXISTS workflow_logs (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    trigger_event   VARCHAR(80) NOT NULL,            -- e.g. 'candidate.scored'
    entity_type     VARCHAR(40) NOT NULL,            -- 'application' | 'candidate' | 'interview'
    entity_id       UUID        NOT NULL,
    action          VARCHAR(80) NOT NULL,            -- e.g. 'move_pipeline_stage', 'send_invite_email'
    status          VARCHAR(20) NOT NULL DEFAULT 'success'
        CHECK (status IN ('success', 'failed', 'skipped')),
    payload         JSONB       NOT NULL DEFAULT '{}',
    error_message   TEXT,
    executed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wf_entity    ON workflow_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_wf_trigger   ON workflow_logs (trigger_event);
CREATE INDEX IF NOT EXISTS idx_wf_executed  ON workflow_logs (executed_at DESC);

COMMENT ON TABLE workflow_logs IS
    'Audit trail of all automated workflow actions triggered by the scoring engine';

-- 2. AI interview invitations — tracks auto-scheduled AI voice interviews
CREATE TABLE IF NOT EXISTS ai_interview_invitations (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id    UUID        NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    job_id          UUID        NOT NULL REFERENCES jobs(id)       ON DELETE CASCADE,
    application_id  UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    room_id         VARCHAR(120) NOT NULL UNIQUE,
    status          VARCHAR(30) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sent', 'opened', 'completed', 'expired')),
    invite_token    VARCHAR(200) NOT NULL UNIQUE,  -- signed JWT for secure CTA link
    email_sent_at   TIMESTAMPTZ,
    opened_at       TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ NOT NULL,
    email_content   TEXT,                          -- Claude-generated email body (archived)
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (candidate_id, job_id)                 -- one active invite per candidate–job pair
);

CREATE INDEX IF NOT EXISTS idx_aii_candidate ON ai_interview_invitations (candidate_id);
CREATE INDEX IF NOT EXISTS idx_aii_job       ON ai_interview_invitations (job_id);
CREATE INDEX IF NOT EXISTS idx_aii_token     ON ai_interview_invitations (invite_token);

COMMENT ON TABLE ai_interview_invitations IS
    'Auto-generated AI interview invites sent to shortlisted candidates';

-- 3. Push notification log — Pusher event delivery record
CREATE TABLE IF NOT EXISTS push_notification_log (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    channel         VARCHAR(200) NOT NULL,          -- e.g. 'private-candidate-<uuid>'
    event_name      VARCHAR(80)  NOT NULL,
    payload         JSONB        NOT NULL DEFAULT '{}',
    sent_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_channel ON push_notification_log (channel);
