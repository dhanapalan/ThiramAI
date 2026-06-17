-- ============================================================
-- 02-session-security.sql
-- Step 12: Security Best Practices — IP monitoring, device fingerprint, session hardening
-- ============================================================

-- Track IP + device fingerprint on refresh tokens (user sessions)
ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS ip_address      INET,
  ADD COLUMN IF NOT EXISTS user_agent      TEXT,
  ADD COLUMN IF NOT EXISTS device_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_fingerprint
  ON refresh_tokens(device_fingerprint) WHERE revoked = FALSE;

-- Track IP + device fingerprint on candidate refresh tokens
ALTER TABLE candidate_refresh_tokens
  ADD COLUMN IF NOT EXISTS ip_address      INET,
  ADD COLUMN IF NOT EXISTS user_agent      TEXT,
  ADD COLUMN IF NOT EXISTS device_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_crt_fingerprint
  ON candidate_refresh_tokens(device_fingerprint) WHERE revoked = FALSE;

-- Login attempt tracking for brute-force protection
CREATE TABLE IF NOT EXISTS login_attempts (
    id          BIGSERIAL PRIMARY KEY,
    identifier  VARCHAR(255) NOT NULL,           -- email or IP
    ip_address  INET NOT NULL,
    user_agent  TEXT,
    success     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_login_attempts_identifier
  ON login_attempts(identifier, created_at DESC);
CREATE INDEX idx_login_attempts_ip
  ON login_attempts(ip_address, created_at DESC);

-- Candidate OTP attempt tracking
CREATE TABLE IF NOT EXISTS otp_attempts (
    id            BIGSERIAL PRIMARY KEY,
    candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    ip_address    INET NOT NULL,
    success       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_otp_attempts_candidate
  ON otp_attempts(candidate_id, created_at DESC);
CREATE INDEX idx_otp_attempts_ip
  ON otp_attempts(ip_address, created_at DESC);

-- Add user_agent to audit_log for richer context
ALTER TABLE audit_log
  ADD COLUMN IF NOT EXISTS user_agent TEXT;
