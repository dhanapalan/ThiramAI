-- Migration 39: Company profile extensions
-- Adds tagline, streams fields and backfills subscription_status

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS tagline VARCHAR(255),
  ADD COLUMN IF NOT EXISTS streams JSONB NOT NULL DEFAULT '[]';

-- Backfill subscription_status from is_active so status filter works consistently
UPDATE companies
SET subscription_status = CASE WHEN is_active THEN 'active' ELSE 'inactive' END
WHERE subscription_status IS NULL;
