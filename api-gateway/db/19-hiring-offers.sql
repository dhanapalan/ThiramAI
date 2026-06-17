-- =============================================================
-- 19 – Hiring Decisions, Offers & Offer Documents
-- =============================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'hiring_decision_value') THEN
    CREATE TYPE hiring_decision_value AS ENUM ('strong_hire', 'hire', 'hold', 'reject');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'offer_status') THEN
    CREATE TYPE offer_status AS ENUM ('draft', 'sent', 'accepted', 'declined', 'revoked', 'expired');
  END IF;
END $$;

-- Final hiring decision per candidate-job pair
CREATE TABLE IF NOT EXISTS hiring_decisions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id        UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  decision      hiring_decision_value NOT NULL,
  notes         TEXT,
  decided_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (candidate_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_hd_candidate ON hiring_decisions(candidate_id);
CREATE INDEX IF NOT EXISTS idx_hd_job       ON hiring_decisions(job_id);

-- Offer letters
CREATE TABLE IF NOT EXISTS offers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id  UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id        UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  salary        NUMERIC(12,2),
  bonus         NUMERIC(12,2),
  equity        VARCHAR(200),
  start_date    DATE,
  offer_status  offer_status DEFAULT 'draft',
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offers_candidate ON offers(candidate_id);
CREATE INDEX IF NOT EXISTS idx_offers_job       ON offers(job_id);
CREATE INDEX IF NOT EXISTS idx_offers_status    ON offers(offer_status);

-- Supporting documents attached to an offer
CREATE TABLE IF NOT EXISTS offer_documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id    UUID NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  file_url    TEXT NOT NULL,
  file_name   VARCHAR(300),
  generated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offer_docs_offer ON offer_documents(offer_id);
