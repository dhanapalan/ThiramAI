-- =============================================================
-- 17 – AI Proctoring: Telemetry, Flags & Risk
-- =============================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'flag_severity') THEN
    CREATE TYPE flag_severity AS ENUM ('low', 'medium', 'high', 'critical');
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'risk_status') THEN
    CREATE TYPE risk_status AS ENUM ('clean', 'suspicious', 'flagged', 'blocked');
  END IF;
END $$;

-- Raw browser / webcam telemetry events
CREATE TABLE IF NOT EXISTS telemetry_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
  event_type  VARCHAR(80) NOT NULL,
  event_data  JSONB DEFAULT '{}',
  timestamp   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_session ON telemetry_events(session_id);
CREATE INDEX IF NOT EXISTS idx_telemetry_type    ON telemetry_events(event_type);

-- Aggregated proctoring flags per session
CREATE TABLE IF NOT EXISTS proctoring_flags (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
  flag_type   VARCHAR(80) NOT NULL,
  severity    flag_severity DEFAULT 'medium',
  details     JSONB DEFAULT '{}',
  timestamp   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proctoring_flags_session ON proctoring_flags(session_id);

-- Overall risk score per session
CREATE TABLE IF NOT EXISTS risk_scores (
  session_id     UUID PRIMARY KEY REFERENCES interview_sessions(id) ON DELETE CASCADE,
  score          NUMERIC(5,2) NOT NULL DEFAULT 0,
  status         risk_status DEFAULT 'clean',
  factors        JSONB DEFAULT '{}',
  calculated_at  TIMESTAMPTZ DEFAULT NOW()
);
