-- =============================================================
-- 12 – Application History (status-change audit trail)
-- =============================================================

CREATE TABLE IF NOT EXISTS application_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  status          application_status NOT NULL,
  changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_application_history_app ON application_history(application_id);
CREATE INDEX IF NOT EXISTS idx_application_history_ts  ON application_history(changed_at);

-- Trigger: automatically log every status change on applications
CREATE OR REPLACE FUNCTION fn_track_application_status()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO application_history (application_id, status, changed_at)
    VALUES (NEW.id, NEW.status, NOW());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_application_status ON applications;
CREATE TRIGGER trg_application_status
  AFTER UPDATE ON applications
  FOR EACH ROW
  EXECUTE FUNCTION fn_track_application_status();
