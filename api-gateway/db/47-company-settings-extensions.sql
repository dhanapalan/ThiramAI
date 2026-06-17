-- Migration: Add smtp_settings and ai_settings to company_settings
ALTER TABLE company_settings
  ADD COLUMN IF NOT EXISTS smtp_settings JSONB DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS ai_settings   JSONB DEFAULT '{}';
