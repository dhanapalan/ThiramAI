-- ============================================================
-- 05-job-management.sql  –  Job versioning, skills, status history
-- Extends the base jobs table from 04-jobs-applications.sql
-- ============================================================

-- ───────────── Job Versions (audit trail for edits) ─────────────
CREATE TABLE IF NOT EXISTS job_versions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id      UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    version     INT NOT NULL DEFAULT 1,
    title       VARCHAR(255) NOT NULL,
    description TEXT,
    department  VARCHAR(150),
    location    VARCHAR(255),
    employment_type VARCHAR(50),
    salary_min  NUMERIC(12,2),
    salary_max  NUMERIC(12,2),
    changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (job_id, version)
);

CREATE INDEX idx_job_versions_job ON job_versions(job_id);

-- ───────────── Skills (shared lookup) ─────────────
CREATE TABLE IF NOT EXISTS skills (
    id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL UNIQUE
);

-- ───────────── Job ↔ Skill mapping ─────────────
CREATE TABLE IF NOT EXISTS job_skills (
    job_id   UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    skill_id UUID NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    PRIMARY KEY (job_id, skill_id)
);

CREATE INDEX idx_job_skills_job ON job_skills(job_id);

-- ───────────── Job Status History ─────────────
CREATE TABLE IF NOT EXISTS job_status_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id      UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    old_status  job_status,
    new_status  job_status NOT NULL,
    changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_job_status_history_job ON job_status_history(job_id);

-- ───────────── Trigger: auto-version on job update ─────────────
CREATE OR REPLACE FUNCTION fn_snapshot_job_version()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO job_versions (job_id, version, title, description, department,
                              location, employment_type, salary_min, salary_max, changed_by)
    VALUES (
        OLD.id,
        COALESCE((SELECT MAX(version) FROM job_versions WHERE job_id = OLD.id), 0) + 1,
        OLD.title, OLD.description, OLD.department,
        OLD.location, OLD.employment_type, OLD.salary_min, OLD.salary_max,
        NEW.created_by   -- best-effort attribution
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_job_version ON jobs;
CREATE TRIGGER trg_job_version
    BEFORE UPDATE ON jobs
    FOR EACH ROW
    WHEN (OLD.title IS DISTINCT FROM NEW.title
       OR OLD.description IS DISTINCT FROM NEW.description
       OR OLD.department IS DISTINCT FROM NEW.department
       OR OLD.location IS DISTINCT FROM NEW.location)
    EXECUTE FUNCTION fn_snapshot_job_version();

-- ───────────── Trigger: auto-track job status changes ─────────────
CREATE OR REPLACE FUNCTION fn_track_job_status()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO job_status_history (job_id, old_status, new_status, changed_by)
        VALUES (OLD.id, OLD.status, NEW.status, NEW.created_by);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_job_status ON jobs;
CREATE TRIGGER trg_job_status
    AFTER UPDATE ON jobs
    FOR EACH ROW
    EXECUTE FUNCTION fn_track_job_status();
