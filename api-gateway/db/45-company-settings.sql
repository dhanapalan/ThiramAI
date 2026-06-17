-- Migration 45: Company settings — tagline, currency, preferred job categories

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS tagline          TEXT,
  ADD COLUMN IF NOT EXISTS currency         VARCHAR(10)  NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS preferred_categories  TEXT[]  NOT NULL DEFAULT '{}';
