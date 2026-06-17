-- =============================================================
-- 33 – Offer Signing Workflow
--      Adds token-based digital signing, expiry, and signature
--      columns to the existing offers table.
-- =============================================================

ALTER TABLE offers
  ADD COLUMN IF NOT EXISTS signing_token  UUID          UNIQUE DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS expires_at     TIMESTAMPTZ         DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS signed_at      TIMESTAMPTZ         DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS signature_name VARCHAR(200)        DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS notes          TEXT                DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_offers_signing_token
  ON offers(signing_token)
  WHERE signing_token IS NOT NULL;
