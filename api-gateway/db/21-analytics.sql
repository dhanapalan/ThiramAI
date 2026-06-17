-- =============================================================
-- 21 – Analytics & Tracking Events
-- =============================================================

CREATE TABLE IF NOT EXISTS analytics_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID REFERENCES companies(id) ON DELETE CASCADE,
  event_type  VARCHAR(120) NOT NULL,
  event_data  JSONB DEFAULT '{}',
  actor_id    UUID,
  actor_type  VARCHAR(20) DEFAULT 'user',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_company ON analytics_events(company_id);
CREATE INDEX IF NOT EXISTS idx_analytics_type    ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_ts      ON analytics_events(created_at);

-- Recommended composite index for common dashboard queries
CREATE INDEX IF NOT EXISTS idx_analytics_company_type_ts
  ON analytics_events(company_id, event_type, created_at DESC);
