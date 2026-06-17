-- ============================================================
-- 06-candidate-management.sql  –  Extended candidate profile
-- Extends the base candidates table from 00-rbac.sql
-- ============================================================

-- ───────────── Candidate Status ─────────────
CREATE TYPE candidate_status AS ENUM (
    'new', 'active', 'passive', 'blacklisted', 'archived'
);

ALTER TABLE candidates
    ADD COLUMN IF NOT EXISTS status candidate_status NOT NULL DEFAULT 'new',
    ADD COLUMN IF NOT EXISTS headline    VARCHAR(255),
    ADD COLUMN IF NOT EXISTS summary     TEXT,
    ADD COLUMN IF NOT EXISTS location    VARCHAR(255),
    ADD COLUMN IF NOT EXISTS linkedin_url TEXT,
    ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ───────────── Candidate Resumes ─────────────
CREATE TABLE IF NOT EXISTS candidate_resumes (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    file_url      TEXT NOT NULL,
    file_name     VARCHAR(255) NOT NULL,
    file_size     INT,                      -- bytes
    mime_type     VARCHAR(100),
    raw_text      TEXT,                      -- extracted plain text
    parsed_data   JSONB,                     -- structured AI parse output
    is_primary    BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_candidate_resumes_cand ON candidate_resumes(candidate_id);

-- ───────────── Candidate ↔ Skill mapping ─────────────
CREATE TABLE IF NOT EXISTS candidate_skills (
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    skill_id     UUID NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    years        SMALLINT,
    source       VARCHAR(30) DEFAULT 'manual',   -- 'manual' | 'parsed'
    PRIMARY KEY (candidate_id, skill_id)
);

CREATE INDEX idx_candidate_skills_cand ON candidate_skills(candidate_id);

-- ───────────── Candidate Experience ─────────────
CREATE TABLE IF NOT EXISTS candidate_experience (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    company_name  VARCHAR(255) NOT NULL,
    title         VARCHAR(255) NOT NULL,
    start_date    DATE,
    end_date      DATE,                     -- NULL = current
    description   TEXT,
    source        VARCHAR(30) DEFAULT 'manual',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_candidate_exp_cand ON candidate_experience(candidate_id);

-- ───────────── Candidate Education ─────────────
CREATE TABLE IF NOT EXISTS candidate_education (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    institution   VARCHAR(255) NOT NULL,
    degree        VARCHAR(255),
    field_of_study VARCHAR(255),
    start_date    DATE,
    end_date      DATE,
    source        VARCHAR(30) DEFAULT 'manual',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_candidate_edu_cand ON candidate_education(candidate_id);
