-- =============================================================
-- 11 – Candidate Extensions: Profile, Certifications, Parsing
-- =============================================================

-- Extended candidate profile (1-to-1)
CREATE TABLE IF NOT EXISTS candidate_profiles (
  candidate_id      UUID PRIMARY KEY REFERENCES candidates(id) ON DELETE CASCADE,
  summary           TEXT,
  years_experience  NUMERIC(4,1),
  current_company   VARCHAR(300),
  "current_role"    VARCHAR(300),
  expected_salary   NUMERIC(12,2),
  notice_period     VARCHAR(60),
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- Professional certifications
CREATE TABLE IF NOT EXISTS candidate_certifications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  name          VARCHAR(300) NOT NULL,
  issuer        VARCHAR(300),
  issued_date   DATE,
  expiry_date   DATE,
  credential_url TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_candidate_certs_cand ON candidate_certifications(candidate_id);

-- Structured resume-parsing output (linked to candidate_resumes)
CREATE TABLE IF NOT EXISTS resume_parsing_results (
  resume_id          UUID PRIMARY KEY REFERENCES candidate_resumes(id) ON DELETE CASCADE,
  parsed_text        TEXT,
  skills_extracted   JSONB DEFAULT '[]',
  experience_years   NUMERIC(4,1),
  education_summary  JSONB DEFAULT '[]',
  metadata           JSONB DEFAULT '{}',
  parsed_at          TIMESTAMPTZ DEFAULT NOW()
);
