-- ============================================================
-- Seed: Roles, Permissions, Role-Permission mapping
-- Runs after 00-rbac.sql creates the tables.
-- ============================================================

-- ───────────── Roles ─────────────
-- Platform roles
INSERT INTO roles (name, display_name, scope, description) VALUES
  ('admin',     'Platform Admin',   'platform', 'Platform super admin'),
  ('support',   'Platform Support', 'platform', 'Customer support — manages tickets and user issues'),
  ('auditor',   'Platform Auditor', 'platform', 'Compliance monitoring — read-only audit access')
ON CONFLICT (name) DO NOTHING;

-- Company roles
INSERT INTO roles (name, display_name, scope, description) VALUES
  ('cxo',       'CXO / Executive',  'company',  'Executive view — read-only dashboards and reports'),
  ('manager',   'Hiring Manager',   'company',  'Hiring manager — manages jobs, teams, and approvals'),
  ('recruiter', 'Recruiter',        'company',  'Recruitment operations — jobs, candidates, interviews'),
  ('hr',        'HR',               'company',  'HR approvals — workflows, compliance, and reports'),
  ('engineer',  'Engineer',         'company',  'Technical interviewer — conducts interviews and feedback')
ON CONFLICT (name) DO NOTHING;

-- External role
INSERT INTO roles (name, display_name, scope, description) VALUES
  ('candidate', 'Candidate',        'global',   'Job applicant — applies to jobs, takes interviews')
ON CONFLICT (name) DO NOTHING;

-- ───────────── Permissions (granular) ─────────────
INSERT INTO permissions (name, description) VALUES
  -- Users
  ('create_user',           'Create user accounts'),
  ('view_users',            'View user profiles'),
  ('edit_user',             'Edit user profiles'),
  ('deactivate_user',       'Deactivate or delete users'),
  ('manage_users',          'Full user management including role assignment'),
  -- Companies
  ('create_company',        'Register a new company'),
  ('view_company',          'View company details'),
  ('edit_company',          'Edit company settings'),
  ('deactivate_company',    'Deactivate or delete a company'),
  -- Jobs
  ('create_job',            'Create a new job posting'),
  ('edit_job',              'Edit an existing job posting'),
  ('publish_job',           'Publish / unpublish a job posting'),
  ('delete_job',            'Remove a job posting'),
  ('view_jobs',             'View job listings'),
  ('apply_job',             'Apply to a job posting'),
  -- Candidates
  ('view_candidates',       'View candidate profiles and applications'),
  ('edit_candidate',        'Edit candidate records and status'),
  ('manage_talent_pool',    'Manage candidate talent pool'),
  -- Interviews
  ('schedule_interview',    'Schedule a new interview'),
  ('conduct_interview',     'Join and conduct an interview session'),
  ('view_interviews',       'View interview details and history'),
  ('edit_interview',        'Modify interview details'),
  ('cancel_interview',      'Cancel a scheduled interview'),
  -- Proctoring
  ('view_proctoring',       'View proctoring events and trust scores'),
  ('manage_proctoring',     'Configure proctoring rules and thresholds'),
  -- Reports & Analytics
  ('view_reports',          'View analytics dashboards and reports'),
  ('export_reports',        'Export reports to CSV/PDF'),
  -- AI
  ('view_ai_results',       'View AI analysis results'),
  ('trigger_ai_analysis',   'Trigger AI analysis on interviews'),
  -- Audit
  ('view_audit_log',        'View platform audit trail'),
  -- Invitations
  ('invite_user',           'Invite a user to join a company'),
  -- Roles
  ('manage_roles',          'Create, edit, and view role definitions')
ON CONFLICT (name) DO NOTHING;

-- ───────────── Role → Permissions ─────────────

-- Admin: everything
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- Manager (hiring manager)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'manager'
  AND p.name IN (
    'create_user', 'view_users', 'edit_user', 'manage_users',
    'view_company', 'edit_company',
    'create_job', 'edit_job', 'publish_job', 'delete_job', 'view_jobs',
    'view_candidates', 'edit_candidate', 'manage_talent_pool',
    'schedule_interview', 'view_interviews', 'edit_interview', 'cancel_interview',
    'view_proctoring', 'manage_proctoring',
    'view_reports', 'export_reports',
    'view_ai_results', 'trigger_ai_analysis',
    'invite_user',
    'manage_roles'
  )
ON CONFLICT DO NOTHING;

-- Recruiter
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'recruiter'
  AND p.name IN (
    'view_users',
    'view_company',
    'create_job', 'edit_job', 'publish_job', 'delete_job', 'view_jobs',
    'view_candidates', 'edit_candidate', 'manage_talent_pool',
    'schedule_interview', 'view_interviews', 'edit_interview', 'cancel_interview',
    'view_proctoring',
    'view_ai_results', 'trigger_ai_analysis',
    'invite_user'
  )
ON CONFLICT DO NOTHING;

-- HR
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'hr'
  AND p.name IN (
    'view_users', 'edit_user',
    'view_company',
    'view_jobs', 'edit_job', 'publish_job', 'delete_job',
    'view_candidates', 'edit_candidate',
    'schedule_interview', 'view_interviews', 'edit_interview',
    'view_proctoring',
    'view_reports', 'export_reports',
    'invite_user'
  )
ON CONFLICT DO NOTHING;

-- Engineer (technical interviewer)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'engineer'
  AND p.name IN (
    'conduct_interview', 'view_interviews', 'edit_interview',
    'view_candidates',
    'view_proctoring',
    'view_ai_results', 'trigger_ai_analysis'
  )
ON CONFLICT DO NOTHING;

-- CXO (executive — dashboards + job oversight)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'cxo'
  AND p.name IN (
    'create_job', 'publish_job', 'view_jobs',
    'view_candidates',
    'view_interviews',
    'view_reports', 'export_reports',
    'view_ai_results'
  )
ON CONFLICT DO NOTHING;

-- Support (platform — customer support)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'support'
  AND p.name IN (
    'view_users', 'edit_user',
    'view_company',
    'view_jobs',
    'view_candidates',
    'view_interviews',
    'view_proctoring',
    'view_reports'
  )
ON CONFLICT DO NOTHING;

-- Auditor (platform — compliance, read-only)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'auditor'
  AND p.name IN (
    'view_users',
    'view_company',
    'view_jobs',
    'view_candidates',
    'view_interviews',
    'view_proctoring',
    'view_reports', 'export_reports',
    'view_ai_results',
    'view_audit_log'
  )
ON CONFLICT DO NOTHING;

-- Candidate (external)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'candidate'
  AND p.name IN (
    'view_jobs',
    'apply_job',
    'view_interviews'
  )
ON CONFLICT DO NOTHING;

-- ───────────── Demo Users ─────────────
-- Passwords use bcrypt with 12 salt rounds (matches api-gateway SALT_ROUNDS)
-- ⚠ Remove these in production!

-- Demo company (matches existing seed if present)
INSERT INTO companies (id, name, slug, domain, industry, is_active)
VALUES (
  'a0000000-0000-0000-0000-000000000001',
  'Acme Corp', 'acme-corp', 'acme.com', 'Technology', TRUE
) ON CONFLICT (slug) DO NOTHING;

-- Admin user  —  admin@acme.com / Admin@12345
INSERT INTO users (id, company_id, email, password_hash, first_name, last_name, status, email_verified)
VALUES (
  'b0000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'admin@acme.com',
  '$2b$12$opQk5P1BcIgV2QB2xd7MbeXZi8uD2weWFiOUCSF6gXoTj7ihvN0zm',
  'Acme', 'Admin', 'active', TRUE
) ON CONFLICT (email) DO NOTHING;

INSERT INTO user_roles (user_id, role_id, company_id)
SELECT 'b0000000-0000-0000-0000-000000000001', r.id, 'a0000000-0000-0000-0000-000000000001'
FROM roles r WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- HR user  —  hr@acme.com / Hr@12345
INSERT INTO users (id, company_id, email, password_hash, first_name, last_name, status, email_verified)
VALUES (
  'b0000000-0000-0000-0000-000000000002',
  'a0000000-0000-0000-0000-000000000001',
  'hr@acme.com',
  '$2b$12$2Ewkoov7x0fuhOnxq96zdu./6IKji.P3NxhblXBpGBx9GItfV1xNO',
  'Acme', 'HR', 'active', TRUE
) ON CONFLICT (email) DO NOTHING;

INSERT INTO user_roles (user_id, role_id, company_id)
SELECT 'b0000000-0000-0000-0000-000000000002', r.id, 'a0000000-0000-0000-0000-000000000001'
FROM roles r WHERE r.name = 'hr'
ON CONFLICT DO NOTHING;

-- Recruiter user  —  recruiter@acme.com / Recruiter@12345
INSERT INTO users (id, company_id, email, password_hash, first_name, last_name, status, email_verified)
VALUES (
  'b0000000-0000-0000-0000-000000000003',
  'a0000000-0000-0000-0000-000000000001',
  'recruiter@acme.com',
  '$2b$12$vpkbr1k3sdS/Yb.D4worWeHig7cvr.9JGO9NBf8Yio8U/JEb6w9c2',
  'Acme', 'Recruiter', 'active', TRUE
) ON CONFLICT (email) DO NOTHING;

INSERT INTO user_roles (user_id, role_id, company_id)
SELECT 'b0000000-0000-0000-0000-000000000003', r.id, 'a0000000-0000-0000-0000-000000000001'
FROM roles r WHERE r.name = 'recruiter'
ON CONFLICT DO NOTHING;
