-- Add application_id to interviews for pipeline linkage
ALTER TABLE interviews
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES applications(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_interviews_application ON interviews(application_id);
