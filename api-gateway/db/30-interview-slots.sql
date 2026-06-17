-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 4: Candidate Scheduling System
-- ─────────────────────────────────────────────────────────────────────────────

-- Slot status lifecycle:
--   available → booked   (candidate books it)
--   available → cancelled (recruiter removes it)
--   booked    → released  (candidate or recruiter cancels booking)
--   available → expired   (past slots auto-expired by a scheduled job)

CREATE TYPE slot_status AS ENUM ('available', 'booked', 'cancelled', 'expired');

-- 1. Recruiter-created bookable time slots
CREATE TABLE IF NOT EXISTS interview_slots (
    id                 UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id         UUID         NOT NULL REFERENCES companies(id)  ON DELETE CASCADE,
    job_id             UUID         REFERENCES jobs(id)                ON DELETE CASCADE,
    -- Optional: pre-link to a specific interview (if recruiter schedules first then sends slots)
    interview_id       UUID         REFERENCES interviews(id)          ON DELETE SET NULL,

    -- Time window
    slot_date          DATE         NOT NULL,
    start_time         TIME         NOT NULL,
    end_time           TIME         NOT NULL,
    timezone           VARCHAR(60)  NOT NULL DEFAULT 'UTC',
    duration_mins      INT          NOT NULL DEFAULT 30
        CHECK (duration_mins BETWEEN 15 AND 480),

    -- Interviewers assigned to this slot (stored as a flat array for simplicity)
    -- Full panel is resolved when the interview is created on booking
    interviewer_ids    UUID[]       NOT NULL DEFAULT '{}',

    status             slot_status  NOT NULL DEFAULT 'available',

    -- Booking fields (populated when status = 'booked')
    booked_by          UUID         REFERENCES candidates(id) ON DELETE SET NULL,
    booked_at          TIMESTAMPTZ,
    resulting_interview_id UUID     REFERENCES interviews(id) ON DELETE SET NULL,

    -- Invite link (one-time invite token from ai_interview_invitations can be reused,
    -- or a dedicated scheduling_invite_token is issued per slot offer)
    invite_token       VARCHAR(200),     -- JWT token for candidate auth

    notes              TEXT,
    created_by         UUID         REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    -- A slot can only be booked by one candidate at a time
    CONSTRAINT slot_time_valid CHECK (end_time > start_time)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_slots_job        ON interview_slots (job_id);
CREATE INDEX IF NOT EXISTS idx_slots_company    ON interview_slots (company_id);
CREATE INDEX IF NOT EXISTS idx_slots_date       ON interview_slots (slot_date, start_time);
CREATE INDEX IF NOT EXISTS idx_slots_status     ON interview_slots (status);
CREATE INDEX IF NOT EXISTS idx_slots_booked_by  ON interview_slots (booked_by);
CREATE INDEX IF NOT EXISTS idx_slots_token      ON interview_slots (invite_token)
    WHERE invite_token IS NOT NULL;

COMMENT ON TABLE interview_slots IS
    'Recruiter-defined bookable interview windows. Candidates pick a slot; '
    'booking is protected by SELECT FOR UPDATE to prevent double-booking.';

-- 2. Scheduling invitations — sent to candidates to let them pick a slot
--    Separate from ai_interview_invitations (which are for AI voice interviews).
CREATE TABLE IF NOT EXISTS scheduling_invitations (
    id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id    UUID         NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    job_id          UUID         NOT NULL REFERENCES jobs(id)       ON DELETE CASCADE,
    application_id  UUID         NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    company_id      UUID         NOT NULL REFERENCES companies(id) ON DELETE CASCADE,

    -- Token embedded in the CTA link — candidate uses this to load available slots
    invite_token    VARCHAR(200) NOT NULL UNIQUE,

    status          VARCHAR(30)  NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'slots_offered', 'accepted', 'rejected', 'expired', 'booked')),

    -- If rejected, optional reason
    reject_reason   TEXT,

    -- The slot chosen (populated when status = 'booked')
    booked_slot_id  UUID         REFERENCES interview_slots(id) ON DELETE SET NULL,

    email_sent_at   TIMESTAMPTZ,
    responded_at    TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ  NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    UNIQUE (candidate_id, job_id)    -- one active scheduling invite per candidate-job
);

CREATE INDEX IF NOT EXISTS idx_sched_inv_candidate ON scheduling_invitations (candidate_id);
CREATE INDEX IF NOT EXISTS idx_sched_inv_token     ON scheduling_invitations (invite_token);
CREATE INDEX IF NOT EXISTS idx_sched_inv_status    ON scheduling_invitations (status);

-- 3. Slot conflict guard view (for quick conflict checking)
--    Returns all booked time windows per interviewer on a given date.
CREATE OR REPLACE VIEW interviewer_booked_windows AS
SELECT
    unnest(s.interviewer_ids)   AS interviewer_id,
    s.slot_date,
    s.start_time,
    s.end_time,
    s.id                        AS slot_id
FROM interview_slots s
WHERE s.status = 'booked';

COMMENT ON VIEW interviewer_booked_windows IS
    'All booked time windows per interviewer — used for conflict detection before booking.';
