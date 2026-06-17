-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 2: Candidate Scoring Engine — Schema Additions
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Extend job_skills with per-skill weightage and required flag
ALTER TABLE job_skills
  ADD COLUMN IF NOT EXISTS required BOOLEAN      NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS weight   NUMERIC(3,2) NOT NULL DEFAULT 1.00
    CHECK (weight BETWEEN 0.10 AND 1.00),
  ADD COLUMN IF NOT EXISTS level    VARCHAR(20)  NOT NULL DEFAULT 'intermediate'
    CHECK (level IN ('beginner', 'intermediate', 'expert'));

COMMENT ON COLUMN job_skills.required IS 'If true, missing this skill heavily penalises the candidate score';
COMMENT ON COLUMN job_skills.weight   IS '0.10–1.00: relative importance of this skill in scoring';
COMMENT ON COLUMN job_skills.level    IS 'Required proficiency level for scoring purposes';

-- 2. Per-job scoring configuration (thresholds & dimension weights)
CREATE TABLE IF NOT EXISTS job_scoring_config (
    job_id               UUID        PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,

    -- Dimension weights — must sum to 1.00
    skill_weight         NUMERIC(3,2) NOT NULL DEFAULT 0.50,
    experience_weight    NUMERIC(3,2) NOT NULL DEFAULT 0.30,
    education_weight     NUMERIC(3,2) NOT NULL DEFAULT 0.20,

    -- Score thresholds (0–100)
    shortlist_threshold  NUMERIC(5,2) NOT NULL DEFAULT 70.00
        CHECK (shortlist_threshold BETWEEN 0 AND 100),
    reject_threshold     NUMERIC(5,2) NOT NULL DEFAULT 40.00
        CHECK (reject_threshold BETWEEN 0 AND 100),

    -- Required experience years (NULL = not enforced)
    required_years       NUMERIC(4,1),

    -- Auto-action flags
    auto_shortlist       BOOLEAN NOT NULL DEFAULT false,
    auto_reject          BOOLEAN NOT NULL DEFAULT false,

    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT weights_sum CHECK (
        ROUND(skill_weight + experience_weight + education_weight, 2) = 1.00
    ),
    CONSTRAINT threshold_order CHECK (
        shortlist_threshold > reject_threshold
    )
);

COMMENT ON TABLE job_scoring_config IS
    'Per-job scoring thresholds and dimension weights for the candidate scoring engine';

-- 3. Semantic similarity cache (avoids repeated Claude API calls per skill pair)
CREATE TABLE IF NOT EXISTS skill_similarity_cache (
    skill_a      VARCHAR(150) NOT NULL,
    skill_b      VARCHAR(150) NOT NULL,
    similarity   NUMERIC(4,3) NOT NULL CHECK (similarity BETWEEN 0 AND 1),
    computed_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    -- Always store skill_a < skill_b alphabetically (canonical order)
    PRIMARY KEY (skill_a, skill_b),
    CONSTRAINT ordered_pair CHECK (skill_a <= skill_b)
);

CREATE INDEX IF NOT EXISTS idx_skill_sim_a ON skill_similarity_cache (skill_a);
CREATE INDEX IF NOT EXISTS idx_skill_sim_b ON skill_similarity_cache (skill_b);

-- 4. Extend candidate_job_scores with education score, semantic bonus,
--    shortlist flag, breakdown JSON, and model attribution
ALTER TABLE candidate_job_scores
  ADD COLUMN IF NOT EXISTS education_score   NUMERIC(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS semantic_score    NUMERIC(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shortlisted       BOOLEAN      NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shortlist_reason  TEXT,
  ADD COLUMN IF NOT EXISTS score_breakdown   JSONB        NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS scored_by         VARCHAR(50)  NOT NULL DEFAULT 'engine',
  ADD COLUMN IF NOT EXISTS dimension_scores  JSONB        NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS recommendation    VARCHAR(20),
  ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW();

COMMENT ON COLUMN candidate_job_scores.dimension_scores IS 'JSON per-dimension scores (skill_score, experience_score, …) written by the scoring engine';
COMMENT ON COLUMN candidate_job_scores.recommendation   IS 'Engine/Claude recommendation: strong_hire | hire | hold | reject | review';
COMMENT ON COLUMN candidate_job_scores.education_score  IS 'Score 0-100 based on highest education level';
COMMENT ON COLUMN candidate_job_scores.semantic_score   IS 'Skill score using semantic similarity (vs exact-only)';
COMMENT ON COLUMN candidate_job_scores.shortlisted      IS 'True when overall_score >= job shortlist threshold';
COMMENT ON COLUMN candidate_job_scores.score_breakdown  IS 'JSON breakdown: matched skills, gaps, required_hit_rate, etc.';
COMMENT ON COLUMN candidate_job_scores.scored_by        IS 'engine | claude | manual';
