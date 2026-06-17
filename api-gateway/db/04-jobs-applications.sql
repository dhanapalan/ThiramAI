-- ============================================================
-- 04-jobs-applications.sql  –  Jobs, Applications, BGV requests
-- ============================================================

-- ───────────── Jobs ─────────────
CREATE TYPE job_status AS ENUM ('draft', 'open', 'paused', 'closed');

CREATE TABLE IF NOT EXISTS jobs (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id   UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    title        VARCHAR(255) NOT NULL,
    description  TEXT,
    department   VARCHAR(150),
    location     VARCHAR(255),
    employment_type VARCHAR(50),          -- full-time, part-time, contract
    salary_min   NUMERIC(12,2),
    salary_max   NUMERIC(12,2),
    status       job_status NOT NULL DEFAULT 'draft',
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    published_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_jobs_company ON jobs(company_id);
CREATE INDEX idx_jobs_status  ON jobs(status);

-- ───────────── Applications (candidate → job) ─────────────
CREATE TYPE application_status AS ENUM (
    'applied', 'screening', 'interviewing', 'offered', 'hired', 'rejected', 'withdrawn'
);

CREATE TABLE IF NOT EXISTS applications (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    job_id        UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    status        application_status NOT NULL DEFAULT 'applied',
    resume_url    TEXT,
    cover_letter  TEXT,
    applied_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (candidate_id, job_id)
);

CREATE INDEX idx_applications_candidate ON applications(candidate_id);
CREATE INDEX idx_applications_job       ON applications(job_id);

-- ───────────── BGV Requests ─────────────
CREATE TYPE bgv_status AS ENUM ('pending', 'in_progress', 'completed', 'failed');
CREATE TYPE bgv_type   AS ENUM ('identity', 'education', 'employment', 'criminal', 'reference');

CREATE TABLE IF NOT EXISTS bgv_requests (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    company_id    UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    assigned_to   UUID REFERENCES users(id) ON DELETE SET NULL,   -- bgv_partner user
    type          bgv_type NOT NULL DEFAULT 'identity',
    status        bgv_status NOT NULL DEFAULT 'pending',
    report_url    TEXT,
    notes         TEXT,
    requested_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bgv_candidate ON bgv_requests(candidate_id);
CREATE INDEX idx_bgv_assigned  ON bgv_requests(assigned_to);

-- ───────────── Agency ↔ Job assignments ─────────────
CREATE TABLE IF NOT EXISTS agency_job_assignments (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id     UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (agency_user_id, job_id)
);

CREATE INDEX idx_aja_agency ON agency_job_assignments(agency_user_id);
