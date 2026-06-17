-- =============================================================
-- 23 – Interview Calendar & Invitations
-- =============================================================

-- Calendar availability for interviewers
CREATE TABLE IF NOT EXISTS interviewer_availability (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week     SMALLINT CHECK (day_of_week BETWEEN 0 AND 6),  -- 0=Sun
  specific_date   DATE,
  start_time      TIME NOT NULL,
  end_time        TIME NOT NULL,
  timezone        VARCHAR(50) DEFAULT 'UTC',
  is_recurring    BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT avail_day_or_date CHECK (day_of_week IS NOT NULL OR specific_date IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_avail_user ON interviewer_availability(user_id);
CREATE INDEX IF NOT EXISTS idx_avail_date ON interviewer_availability(specific_date) WHERE specific_date IS NOT NULL;

-- Interview invitations (sent to panelists & candidate)
CREATE TABLE IF NOT EXISTS interview_invitations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id    UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  invitee_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  invitee_email   VARCHAR(255) NOT NULL,
  invitee_role    VARCHAR(30) DEFAULT 'interviewer',
  status          VARCHAR(30) DEFAULT 'pending'
                  CHECK (status IN ('pending','accepted','declined','tentative')),
  responded_at    TIMESTAMPTZ,
  calendar_event_id VARCHAR(300),
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invitations_interview ON interview_invitations(interview_id);
CREATE INDEX IF NOT EXISTS idx_invitations_user      ON interview_invitations(invitee_user_id);

-- Interview reschedule history
CREATE TABLE IF NOT EXISTS interview_reschedules (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id    UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  old_scheduled_at TIMESTAMPTZ NOT NULL,
  new_scheduled_at TIMESTAMPTZ NOT NULL,
  reason          TEXT,
  rescheduled_by  UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reschedule_interview ON interview_reschedules(interview_id);

-- Permissions for calendar features
INSERT INTO permissions (name, description) VALUES
  ('manage_availability', 'Manage interviewer availability slots'),
  ('view_calendar', 'View interview calendar')
ON CONFLICT (name) DO NOTHING;

-- Grant to roles
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('recruiter','manager','hr') AND p.name = 'view_calendar'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('engineer','recruiter','manager','hr') AND p.name = 'manage_availability'
ON CONFLICT DO NOTHING;
