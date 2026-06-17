-- =============================================================
-- 15 – Video Interview Sessions & Participants
-- =============================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'session_status') THEN
    CREATE TYPE session_status AS ENUM (
      'scheduled', 'in_progress', 'completed', 'cancelled'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS interview_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id    UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  room_id         VARCHAR(200) UNIQUE NOT NULL,
  status          session_status DEFAULT 'scheduled',
  start_time      TIMESTAMPTZ,
  end_time        TIMESTAMPTZ,
  recording_url   TEXT,
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interview_sessions_interview ON interview_sessions(interview_id);
CREATE INDEX IF NOT EXISTS idx_interview_sessions_room      ON interview_sessions(room_id);

CREATE TABLE IF NOT EXISTS session_participants (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
  user_id     UUID,
  role        VARCHAR(30) NOT NULL DEFAULT 'candidate',
  display_name VARCHAR(200),
  joined_at   TIMESTAMPTZ,
  left_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_session_parts_session ON session_participants(session_id);
