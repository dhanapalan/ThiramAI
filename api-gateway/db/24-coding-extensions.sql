-- =============================================================
-- 24 – Coding Assessment Extensions
-- =============================================================

-- Track when candidates start / finish a coding test
CREATE TABLE IF NOT EXISTS coding_test_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id       UUID NOT NULL REFERENCES coding_tests(id) ON DELETE CASCADE,
  candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  started_at    TIMESTAMPTZ DEFAULT NOW(),
  finished_at   TIMESTAMPTZ,
  status        VARCHAR(30) DEFAULT 'in_progress'
                CHECK (status IN ('in_progress','submitted','timed_out','abandoned')),
  total_score   NUMERIC(6,2),
  max_score     NUMERIC(6,2),
  invite_token  VARCHAR(200) UNIQUE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(test_id, candidate_id)
);

CREATE INDEX IF NOT EXISTS idx_coding_sessions_candidate ON coding_test_sessions(candidate_id);
CREATE INDEX IF NOT EXISTS idx_coding_sessions_test      ON coding_test_sessions(test_id);
CREATE INDEX IF NOT EXISTS idx_coding_sessions_token     ON coding_test_sessions(invite_token);

-- Add status column to coding_submissions for run vs submit
ALTER TABLE coding_submissions ADD COLUMN IF NOT EXISTS status VARCHAR(30)
  DEFAULT 'submitted' CHECK (status IN ('run','submitted'));

-- Add test_session_id to coding_submissions
ALTER TABLE coding_submissions ADD COLUMN IF NOT EXISTS session_id UUID
  REFERENCES coding_test_sessions(id) ON DELETE SET NULL;

-- ─── RBAC permissions ───
INSERT INTO permissions (name, description) VALUES
  ('manage_assessments',   'Create, edit and delete coding tests & questions'),
  ('view_assessments',     'View coding tests and submission results'),
  ('take_assessment',      'Candidate: take a coding assessment')
ON CONFLICT (name) DO NOTHING;

-- Grant to roles
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin','recruiter','manager','hr')
  AND p.name IN ('manage_assessments','view_assessments')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'engineer' AND p.name = 'view_assessments'
ON CONFLICT DO NOTHING;
