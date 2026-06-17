-- =============================================================
-- 25 – Proctoring Extensions: Coding session support + indexes
-- =============================================================

-- Allow telemetry/flags/risk to reference coding_test_sessions too
ALTER TABLE telemetry_events
  ADD COLUMN IF NOT EXISTS coding_session_id UUID REFERENCES coding_test_sessions(id) ON DELETE CASCADE;

ALTER TABLE proctoring_flags
  ADD COLUMN IF NOT EXISTS coding_session_id UUID REFERENCES coding_test_sessions(id) ON DELETE CASCADE;

-- risk_scores PK is session_id (interview) — add separate table for coding
CREATE TABLE IF NOT EXISTS coding_risk_scores (
  coding_session_id  UUID PRIMARY KEY REFERENCES coding_test_sessions(id) ON DELETE CASCADE,
  score              NUMERIC(5,2) NOT NULL DEFAULT 0,
  status             risk_status DEFAULT 'clean',
  factors            JSONB DEFAULT '{}',
  calculated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_coding_session ON telemetry_events(coding_session_id);
CREATE INDEX IF NOT EXISTS idx_proctoring_flags_coding  ON proctoring_flags(coding_session_id);

-- Grant proctoring permissions to candidates (so they can report events)
INSERT INTO permissions (name, description) VALUES
  ('report_proctoring', 'Submit proctoring telemetry events')
ON CONFLICT (name) DO NOTHING;

-- Candidates need report_proctoring
DO $$
BEGIN
  INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
  WHERE r.name = 'candidate' AND p.name = 'report_proctoring'
  ON CONFLICT DO NOTHING;
EXCEPTION WHEN undefined_table THEN NULL;
END $$;
