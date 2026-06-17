-- ============================================================
-- Company Subscriptions & Billing Extensions
-- Adds subscription, billing, and payment columns to companies
-- ============================================================

ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_plan VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_starts_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS subscription_ends_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS billing_cycle VARCHAR(20);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS billing_email VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS billing_address TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS payment_method_reference VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS total_user_seats INTEGER DEFAULT 50;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS price_per_month NUMERIC(10,2);
