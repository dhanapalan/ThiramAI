-- =============================================================
-- 48 – Session Recording
-- =============================================================

DO $$ BEGIN
  CREATE TYPE recording_status AS ENUM ('uploading', 'stitching', 'ready', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE recording_kind AS ENUM ('session', 'room_scan');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Main recordings table
CREATE TABLE IF NOT EXISTS session_recordings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id            UUID REFERENCES interview_sessions(id) ON DELETE SET NULL,
  kind                  recording_kind NOT NULL DEFAULT 'session',
  status                recording_status NOT NULL DEFAULT 'uploading',
  storage_key           TEXT,
  mime_type             VARCHAR(80) DEFAULT 'video/mp4',
  file_size_bytes       BIGINT,
  duration_seconds      NUMERIC(8,2),
  recording_started_at  TIMESTAMPTZ,
  recording_ended_at    TIMESTAMPTZ,
  thumbnails            JSONB DEFAULT '[]',
  total_chunks          INTEGER DEFAULT 0,
  received_chunks       INTEGER DEFAULT 0,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recordings_session  ON session_recordings(session_id);
CREATE INDEX IF NOT EXISTS idx_recordings_status   ON session_recordings(status);
CREATE INDEX IF NOT EXISTS idx_recordings_kind     ON session_recordings(kind);

-- Individual chunk tracking (for resumable uploads)
CREATE TABLE IF NOT EXISTS recording_chunks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recording_id  UUID NOT NULL REFERENCES session_recordings(id) ON DELETE CASCADE,
  chunk_index   INTEGER NOT NULL,
  storage_key   TEXT NOT NULL,
  size_bytes    INTEGER DEFAULT 0,
  received_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (recording_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_recording ON recording_chunks(recording_id);

-- Extension sessions (lockdown tracking)
CREATE TABLE IF NOT EXISTS extension_sessions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          UUID REFERENCES interview_sessions(id) ON DELETE CASCADE,
  extension_version   VARCHAR(20),
  connected_at        TIMESTAMPTZ DEFAULT NOW(),
  disconnected_at     TIMESTAMPTZ,
  policy_violations   JSONB DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_ext_sessions_session ON extension_sessions(session_id);

-- Room scan status on interview sessions (safe column addition)
ALTER TABLE interview_sessions
  ADD COLUMN IF NOT EXISTS room_scan_status  VARCHAR(20) DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS room_scan_recording_id UUID REFERENCES session_recordings(id);

-- RBAC permissions for recordings
INSERT INTO permissions (name, description) VALUES
  ('view_recordings',     'View session video recordings'),
  ('download_recordings', 'Download session video recordings'),
  ('manage_recordings',   'Delete/archive recordings')
ON CONFLICT (name) DO NOTHING;
