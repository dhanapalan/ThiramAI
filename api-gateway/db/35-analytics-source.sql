-- Phase 15: Analytics — add source-of-hire and hired_at tracking to applications
ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS source   VARCHAR(100) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS hired_at TIMESTAMPTZ  DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_applications_source  ON applications(source)  WHERE source IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_applications_hired_at ON applications(hired_at) WHERE hired_at IS NOT NULL;

-- Auto-set hired_at when status transitions to 'hired'
CREATE OR REPLACE FUNCTION set_hired_at()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'hired' AND OLD.status <> 'hired' THEN
    NEW.hired_at = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_set_hired_at ON applications;
CREATE TRIGGER trg_set_hired_at
  BEFORE UPDATE ON applications
  FOR EACH ROW EXECUTE FUNCTION set_hired_at();
