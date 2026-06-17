-- =============================================================
-- 09 – Company Settings & Extended Company Fields
-- =============================================================

-- Add missing columns to companies
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS size        VARCHAR(50),
  ADD COLUMN IF NOT EXISTS country     VARCHAR(100),
  ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ DEFAULT NOW();

-- Company-level settings (1-to-1 with companies)
CREATE TABLE IF NOT EXISTS company_settings (
  company_id        UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  logo_url          TEXT,
  career_page_url   TEXT,
  timezone          VARCHAR(64)  DEFAULT 'UTC',
  default_language  VARCHAR(10)  DEFAULT 'en',
  branding_theme    JSONB        DEFAULT '{}',
  created_at        TIMESTAMPTZ  DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  DEFAULT NOW()
);
