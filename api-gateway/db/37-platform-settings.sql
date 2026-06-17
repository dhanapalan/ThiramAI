-- ============================================================
-- Platform Settings — DB-backed runtime configuration
-- Allows admins to configure SMTP, Stripe, OAuth, BGV from UI
-- ============================================================

CREATE TABLE IF NOT EXISTS platform_settings (
  key         VARCHAR(100) PRIMARY KEY,
  value       TEXT,
  category    VARCHAR(50)  NOT NULL DEFAULT 'general',
  is_secret   BOOLEAN      NOT NULL DEFAULT FALSE,
  description TEXT,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ─── Email / SMTP ────────────────────────────────────────────
INSERT INTO platform_settings (key, category, is_secret, description, value) VALUES
  ('smtp_host',     'email', FALSE, 'SMTP server hostname',           NULL),
  ('smtp_port',     'email', FALSE, 'SMTP port (587 for TLS)',        '587'),
  ('smtp_user',     'email', FALSE, 'SMTP username / login address',  NULL),
  ('smtp_pass',     'email', TRUE,  'SMTP password',                  NULL),
  ('email_from',    'email', FALSE, 'Sender address shown to recipients', 'noreply@hiringplatform.com'),
  ('recruiter_app_url', 'email', FALSE, 'Recruiter portal public URL (for invitation links)', 'http://localhost:3001'),
  ('candidate_app_url', 'email', FALSE, 'Candidate portal public URL (for assessment links)', 'http://localhost:3000')
ON CONFLICT (key) DO NOTHING;

-- ─── Stripe / Billing ────────────────────────────────────────
INSERT INTO platform_settings (key, category, is_secret, description, value) VALUES
  ('stripe_publishable_key', 'billing', FALSE, 'Stripe publishable key (pk_test_… or pk_live_…)', NULL),
  ('stripe_secret_key',      'billing', TRUE,  'Stripe secret key (sk_test_… or sk_live_…)',      NULL),
  ('stripe_webhook_secret',  'billing', TRUE,  'Stripe webhook signing secret (whsec_…)',          NULL)
ON CONFLICT (key) DO NOTHING;

-- ─── OAuth ───────────────────────────────────────────────────
INSERT INTO platform_settings (key, category, is_secret, description, value) VALUES
  ('google_client_id',       'oauth', FALSE, 'Google OAuth client ID',     NULL),
  ('google_client_secret',   'oauth', TRUE,  'Google OAuth client secret', NULL),
  ('linkedin_client_id',     'oauth', FALSE, 'LinkedIn OAuth client ID',   NULL),
  ('linkedin_client_secret', 'oauth', TRUE,  'LinkedIn OAuth client secret', NULL)
ON CONFLICT (key) DO NOTHING;

-- ─── BGV (Background Verification) ──────────────────────────
INSERT INTO platform_settings (key, category, is_secret, description, value) VALUES
  ('bgv_vendor_url',        'bgv', FALSE, 'BGV vendor REST API base URL',           NULL),
  ('bgv_vendor_api_key',    'bgv', TRUE,  'BGV vendor API key',                     NULL),
  ('bgv_webhook_secret',    'bgv', TRUE,  'HMAC secret for verifying BGV webhooks', NULL)
ON CONFLICT (key) DO NOTHING;

-- Trigger: auto-update updated_at
CREATE OR REPLACE FUNCTION trg_platform_settings_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_platform_settings_ts ON platform_settings;
CREATE TRIGGER trg_platform_settings_ts
  BEFORE UPDATE ON platform_settings
  FOR EACH ROW EXECUTE FUNCTION trg_platform_settings_updated_at();
