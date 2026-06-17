-- =============================================================
-- 10 – Job Extensions: Multi-location & Sourcing
-- =============================================================

-- Multiple locations per job
CREATE TABLE IF NOT EXISTS job_locations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  city            VARCHAR(200),
  country         VARCHAR(100),
  remote_allowed  BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_locations_job ON job_locations(job_id);

-- Where the job was posted / sourced
CREATE TABLE IF NOT EXISTS job_sources (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  source_name VARCHAR(200) NOT NULL,
  source_url  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_sources_job ON job_sources(job_id);
