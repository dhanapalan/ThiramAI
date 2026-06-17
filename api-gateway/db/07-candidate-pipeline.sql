-- ============================================================
-- 07-candidate-pipeline.sql  –  Pipeline stages & history
-- ============================================================

-- ───────────── Pipeline Stage Definitions ─────────────
-- Companies can customise stages; these are seeded defaults.
CREATE TABLE IF NOT EXISTS pipeline_stages (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,   -- NULL = global default
    name       VARCHAR(100) NOT NULL,
    display    VARCHAR(150) NOT NULL,
    position   INT NOT NULL DEFAULT 0,       -- ordering within the pipeline
    color      VARCHAR(20),                  -- hex color for UI
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, name)
);

-- ───────────── Candidate Pipeline (current stage per application) ─────────────
CREATE TABLE IF NOT EXISTS candidate_pipeline (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id  UUID NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
    stage_id        UUID NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT,
    entered_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_candidate_pipeline_app   ON candidate_pipeline(application_id);
CREATE INDEX idx_candidate_pipeline_stage ON candidate_pipeline(stage_id);

-- ───────────── Pipeline History ─────────────
CREATE TABLE IF NOT EXISTS pipeline_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id  UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    from_stage_id   UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
    to_stage_id     UUID NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT,
    changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_pipeline_history_app ON pipeline_history(application_id);

-- ───────────── Seed default pipeline stages ─────────────
INSERT INTO pipeline_stages (company_id, name, display, position, color) VALUES
    (NULL, 'applied',     'Applied',     0, '#3B82F6'),
    (NULL, 'screening',   'Screening',   1, '#F59E0B'),
    (NULL, 'interview',   'Interview',   2, '#8B5CF6'),
    (NULL, 'assessment',  'Assessment',  3, '#EC4899'),
    (NULL, 'offer',       'Offer',       4, '#10B981'),
    (NULL, 'hired',       'Hired',       5, '#059669'),
    (NULL, 'rejected',    'Rejected',    6, '#EF4444')
ON CONFLICT (company_id, name) DO NOTHING;

-- ───────────── Auto-create pipeline row on new application ─────────────
CREATE OR REPLACE FUNCTION fn_init_pipeline()
RETURNS TRIGGER AS $$
DECLARE
    default_stage UUID;
BEGIN
    SELECT id INTO default_stage
      FROM pipeline_stages
     WHERE company_id IS NULL AND name = 'applied'
     LIMIT 1;

    IF default_stage IS NOT NULL THEN
        INSERT INTO candidate_pipeline (application_id, stage_id)
        VALUES (NEW.id, default_stage);
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_init_pipeline ON applications;
CREATE TRIGGER trg_init_pipeline
    AFTER INSERT ON applications
    FOR EACH ROW
    EXECUTE FUNCTION fn_init_pipeline();

-- ───────────── New permissions for pipeline management ─────────────
INSERT INTO permissions (name, description) VALUES
    ('manage_pipeline', 'Move candidates through pipeline stages'),
    ('view_pipeline',   'View pipeline stages and candidate positions')
ON CONFLICT (name) DO NOTHING;

-- Grant pipeline permissions to recruiter, manager, hr
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('recruiter', 'manager', 'hr')
  AND p.name IN ('manage_pipeline', 'view_pipeline')
ON CONFLICT DO NOTHING;

-- Grant view to engineer, cxo, admin
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('engineer', 'cxo', 'admin')
  AND p.name = 'view_pipeline'
ON CONFLICT DO NOTHING;

-- Admin gets all
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin'
  AND p.name = 'manage_pipeline'
ON CONFLICT DO NOTHING;
