-- ============================================================
-- 22-candidate-search.sql  –  Full-text search for candidates
-- PostgreSQL FTS with tsvector columns, GIN indexes, and
-- composite search across candidates + skills + experience +
-- education + profiles
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- required for gin_trgm_ops below

-- ───────────── tsvector column on candidates ─────────────
ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS search_vector tsvector;

-- Populate from existing data
UPDATE candidates SET search_vector =
  to_tsvector('english',
    COALESCE(first_name, '') || ' ' ||
    COALESCE(last_name, '')  || ' ' ||
    COALESCE(email, '')      || ' ' ||
    COALESCE(phone, '')      || ' ' ||
    COALESCE(headline, '')   || ' ' ||
    COALESCE(summary, '')    || ' ' ||
    COALESCE(location, '')
  )
WHERE search_vector IS NULL;

-- GIN index for fast FTS
CREATE INDEX IF NOT EXISTS idx_candidates_fts ON candidates USING GIN(search_vector);

-- Trigger to keep search_vector in sync
CREATE OR REPLACE FUNCTION fn_candidates_search_vector()
RETURNS TRIGGER AS $$
BEGIN
  NEW.search_vector := to_tsvector('english',
    COALESCE(NEW.first_name, '') || ' ' ||
    COALESCE(NEW.last_name, '')  || ' ' ||
    COALESCE(NEW.email, '')      || ' ' ||
    COALESCE(NEW.phone, '')      || ' ' ||
    COALESCE(NEW.headline, '')   || ' ' ||
    COALESCE(NEW.summary, '')    || ' ' ||
    COALESCE(NEW.location, '')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_candidates_search_vector ON candidates;
CREATE TRIGGER trg_candidates_search_vector
  BEFORE INSERT OR UPDATE OF first_name, last_name, email, phone, headline, summary, location
  ON candidates
  FOR EACH ROW
  EXECUTE FUNCTION fn_candidates_search_vector();

-- ───────────── Indexes for filter columns ─────────────
CREATE INDEX IF NOT EXISTS idx_candidates_location ON candidates(location);
CREATE INDEX IF NOT EXISTS idx_candidate_profiles_exp ON candidate_profiles(years_experience);
CREATE INDEX IF NOT EXISTS idx_candidate_profiles_salary ON candidate_profiles(expected_salary);

-- ───────────── FTS index on skills for skill-text matching ─────────────
CREATE INDEX IF NOT EXISTS idx_skills_name_trgm ON skills USING GIN(name gin_trgm_ops);


-- ───────────── Add search_candidates permission ─────────────
INSERT INTO permissions (name, description) VALUES
  ('search_candidates', 'Search and filter candidates')
ON CONFLICT (name) DO NOTHING;

-- Grant to recruiter, manager, hr, admin, cxo
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('recruiter', 'manager', 'hr', 'admin', 'cxo')
  AND p.name = 'search_candidates'
ON CONFLICT DO NOTHING;
