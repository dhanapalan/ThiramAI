-- =============================================================
-- 34 – BGV Extensions
--      Adds vendor tracking, job context, and metadata columns
--      to the existing bgv_requests table.
-- =============================================================

ALTER TABLE bgv_requests
  ADD COLUMN IF NOT EXISTS job_id        UUID         REFERENCES jobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vendor_ref    VARCHAR(200) DEFAULT NULL,   -- ID returned by vendor API
  ADD COLUMN IF NOT EXISTS vendor_name   VARCHAR(100) DEFAULT NULL,   -- e.g. "checkr", "hireright"
  ADD COLUMN IF NOT EXISTS initiated_at  TIMESTAMPTZ  DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS completed_at  TIMESTAMPTZ  DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS metadata      JSONB        DEFAULT NULL;   -- vendor webhook payload

CREATE INDEX IF NOT EXISTS idx_bgv_job    ON bgv_requests(job_id) WHERE job_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bgv_vendor ON bgv_requests(vendor_ref) WHERE vendor_ref IS NOT NULL;
