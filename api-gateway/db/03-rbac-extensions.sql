-- ============================================================
-- 03-rbac-extensions.sql  –  External partner roles & permissions
-- agency, external_interviewer, bgv_partner
-- ============================================================

-- 1. Extend role_scope enum with 'external'
ALTER TYPE role_scope ADD VALUE IF NOT EXISTS 'external';

-- 2. Insert new roles
INSERT INTO roles (name, display_name, scope, description) VALUES
  ('agency',               'Agency Partner',           'external', 'Staffing agency – submits candidates for open positions'),
  ('external_interviewer', 'External Interviewer',     'external', 'External interview panel member – conducts interviews on behalf of a company'),
  ('bgv_partner',          'BGV Partner',              'external', 'Background verification partner – runs background checks on candidates')
ON CONFLICT (name) DO NOTHING;

-- 3. Insert new permissions
INSERT INTO permissions (name, description) VALUES
  ('submit_candidate',           'Submit a candidate for an open position (agency)'),
  ('view_assigned_jobs',         'View jobs assigned to the agency'),
  ('manage_agency_candidates',   'Manage candidates submitted by the agency'),
  ('conduct_external_interview', 'Conduct an interview as an external panel member'),
  ('view_assigned_interviews',   'View interviews assigned to external interviewer'),
  ('submit_interview_feedback',  'Submit feedback for a conducted interview'),
  ('view_bgv_requests',          'View background verification requests'),
  ('submit_bgv_report',          'Submit a background verification report'),
  ('manage_bgv',                 'Manage background verification workflows (internal)')
ON CONFLICT (name) DO NOTHING;

-- 4. Role → Permission mappings

-- agency
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'agency'
  AND p.name IN (
    'submit_candidate',
    'view_assigned_jobs',
    'manage_agency_candidates',
    'view_candidates'
  )
ON CONFLICT DO NOTHING;

-- external_interviewer
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'external_interviewer'
  AND p.name IN (
    'conduct_external_interview',
    'view_assigned_interviews',
    'submit_interview_feedback'
  )
ON CONFLICT DO NOTHING;

-- bgv_partner
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'bgv_partner'
  AND p.name IN (
    'view_bgv_requests',
    'submit_bgv_report',
    'view_candidates'
  )
ON CONFLICT DO NOTHING;

-- Grant manage_bgv to admin so they can manage the BGV workflow
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin'
  AND p.name = 'manage_bgv'
ON CONFLICT DO NOTHING;

-- Grant manage_bgv to hr so they can initiate verification requests
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'hr'
  AND p.name = 'manage_bgv'
ON CONFLICT DO NOTHING;
