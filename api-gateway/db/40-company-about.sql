-- Migration 40: Company about & stream detail fields
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS description      VARCHAR(500),
  ADD COLUMN IF NOT EXISTS full_description TEXT,
  ADD COLUMN IF NOT EXISTS stream_settings  JSONB NOT NULL DEFAULT '{}';
