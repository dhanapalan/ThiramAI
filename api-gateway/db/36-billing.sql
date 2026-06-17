-- ============================================================
-- Phase 16: Billing & Subscriptions
-- ============================================================

-- Permissions
INSERT INTO permissions (name, description) VALUES
  ('manage_billing', 'Manage subscription plans and billing'),
  ('view_billing',   'View subscription status and invoices')
ON CONFLICT (name) DO NOTHING;

-- Grant to admin (all) and manager
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin'
  AND p.name IN ('manage_billing', 'view_billing')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'manager'
  AND p.name IN ('manage_billing', 'view_billing')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'hr'
  AND p.name = 'view_billing'
ON CONFLICT DO NOTHING;

-- BGV permissions (retroactive from Phase 14)
INSERT INTO permissions (name, description) VALUES
  ('manage_bgv',          'Create and manage BGV requests'),
  ('view_bgv_requests',   'View assigned BGV verification requests'),
  ('submit_bgv_report',   'Submit BGV report for a request')
ON CONFLICT (name) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name IN ('admin', 'manager', 'hr', 'recruiter')
  AND p.name IN ('manage_bgv', 'view_bgv_requests')
ON CONFLICT DO NOTHING;

-- ─── Subscription Plans (catalogue) ────────────────────────────────────────

CREATE TABLE IF NOT EXISTS subscription_plans (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(50)  NOT NULL UNIQUE,        -- free / starter / pro / enterprise
  display_name  VARCHAR(100) NOT NULL,
  price_monthly NUMERIC(10,2) NOT NULL DEFAULT 0,
  price_yearly  NUMERIC(10,2) NOT NULL DEFAULT 0,
  stripe_monthly_price_id VARCHAR(100) DEFAULT NULL, -- Stripe Price ID (monthly)
  stripe_yearly_price_id  VARCHAR(100) DEFAULT NULL, -- Stripe Price ID (yearly)
  -- Limits (-1 = unlimited)
  max_active_jobs    INTEGER NOT NULL DEFAULT 3,
  max_users          INTEGER NOT NULL DEFAULT 5,
  max_ai_calls_month INTEGER NOT NULL DEFAULT 10,
  max_bgv_month      INTEGER NOT NULL DEFAULT 0,
  features           JSONB    NOT NULL DEFAULT '[]',
  is_active          BOOLEAN  NOT NULL DEFAULT TRUE,
  sort_order         INTEGER  NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO subscription_plans
  (name, display_name, price_monthly, price_yearly, max_active_jobs, max_users, max_ai_calls_month, max_bgv_month, features, sort_order)
VALUES
  ('free',       'Free',       0,    0,    3,  5,  10,  0, '["3 active jobs","5 team members","10 AI calls/month","Basic analytics"]', 0),
  ('starter',    'Starter',    99,   990,  10, 15, 100, 5, '["10 active jobs","15 team members","100 AI calls/month","5 BGV checks/month","Full analytics","Email support"]', 1),
  ('pro',        'Pro',        299,  2990, 50, 50, 500, 20,'["50 active jobs","50 team members","500 AI calls/month","20 BGV checks/month","Advanced analytics","Priority support","Custom roles"]', 2),
  ('enterprise', 'Enterprise', 999,  9990, -1, -1, -1,  -1,'["Unlimited jobs","Unlimited users","Unlimited AI calls","Unlimited BGV","White-label","SSO","Dedicated CSM"]', 3)
ON CONFLICT (name) DO NOTHING;

-- ─── Company Subscriptions (one active per company) ────────────────────────

CREATE TABLE IF NOT EXISTS company_subscriptions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id            UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan_id               UUID NOT NULL REFERENCES subscription_plans(id),
  stripe_customer_id    VARCHAR(100) DEFAULT NULL,
  stripe_subscription_id VARCHAR(100) DEFAULT NULL,
  status                VARCHAR(30) NOT NULL DEFAULT 'active',
    -- active | trialing | past_due | canceled | unpaid | paused
  billing_cycle         VARCHAR(10) NOT NULL DEFAULT 'monthly', -- monthly | yearly
  current_period_start  TIMESTAMPTZ DEFAULT NULL,
  current_period_end    TIMESTAMPTZ DEFAULT NULL,
  cancel_at_period_end  BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at           TIMESTAMPTZ DEFAULT NULL,
  trial_end             TIMESTAMPTZ DEFAULT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id)  -- only one active subscription per company
);

-- Seed free plan for existing companies that have none
INSERT INTO company_subscriptions (company_id, plan_id, status)
SELECT c.id, p.id, 'active'
FROM companies c
CROSS JOIN subscription_plans p
WHERE p.name = 'free'
  AND NOT EXISTS (
    SELECT 1 FROM company_subscriptions cs WHERE cs.company_id = c.id
  )
ON CONFLICT (company_id) DO NOTHING;

-- ─── Usage Records ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS usage_records (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  metric      VARCHAR(50) NOT NULL,      -- ai_call | bgv_check | interview_session
  period      CHAR(7) NOT NULL,          -- YYYY-MM
  count       INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, metric, period)
);

CREATE INDEX IF NOT EXISTS idx_usage_records_company_period ON usage_records(company_id, period);

-- ─── Invoices ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS invoices (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  stripe_invoice_id   VARCHAR(100) UNIQUE DEFAULT NULL,
  amount_cents        INTEGER NOT NULL DEFAULT 0,
  currency            CHAR(3) NOT NULL DEFAULT 'usd',
  status              VARCHAR(20) NOT NULL DEFAULT 'draft',
    -- draft | open | paid | void | uncollectible
  description         TEXT DEFAULT NULL,
  pdf_url             TEXT DEFAULT NULL,
  hosted_url          TEXT DEFAULT NULL,
  period_start        TIMESTAMPTZ DEFAULT NULL,
  period_end          TIMESTAMPTZ DEFAULT NULL,
  due_date            TIMESTAMPTZ DEFAULT NULL,
  paid_at             TIMESTAMPTZ DEFAULT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_company_id ON invoices(company_id);
CREATE INDEX IF NOT EXISTS idx_invoices_stripe_id  ON invoices(stripe_invoice_id) WHERE stripe_invoice_id IS NOT NULL;
