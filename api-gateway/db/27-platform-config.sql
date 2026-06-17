-- ============================================================
-- Platform Configuration Extensions
-- Defines tables to hold dynamic feature flags and AI model configs
-- ============================================================

CREATE TABLE IF NOT EXISTS feature_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR(100) UNIQUE NOT NULL,
  description TEXT,
  enabled BOOLEAN DEFAULT false,
  scope VARCHAR(50) DEFAULT 'global' CHECK (scope IN ('global', 'company', 'role')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  provider VARCHAR(100) NOT NULL,
  endpoint VARCHAR(255) NOT NULL,
  model VARCHAR(100) NOT NULL,
  purpose TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Basic Seed for Feature Flags (Matches previous NextJS mock behavior)
INSERT INTO feature_flags (key, description, enabled, scope) VALUES
  ('ai_jd_generation', 'AI-powered job description generation', true, 'global'),
  ('ai_resume_parsing', 'Automated resume parsing and extraction', true, 'global'),
  ('ai_candidate_screening', 'AI candidate scoring and ranking', true, 'company'),
  ('video_interviews', 'Live video interview sessions', true, 'global'),
  ('proctoring', 'AI-powered exam proctoring', true, 'company'),
  ('bgv_integration', 'Background verification integration', false, 'global'),
  ('sso_saml', 'SSO/SAML authentication for enterprise', false, 'company'),
  ('api_access', 'External API access for integrations', false, 'company'),
  ('advanced_analytics', 'Advanced analytics and reporting', true, 'role'),
  ('bulk_import', 'Bulk candidate import via CSV', true, 'global')
ON CONFLICT (key) DO NOTHING;

-- Basic Seed for AI Models
INSERT INTO ai_models (name, provider, endpoint, model, purpose, is_active) VALUES
  ('Resume Parser', 'OpenAI', '/api/ai/parse-resume', 'gpt-4o-mini', 'Extract structured data from resumes', true),
  ('JD Generator', 'OpenAI', '/api/jd/generate', 'gpt-4o', 'Generate job descriptions from requirements', true),
  ('Candidate Screener', 'OpenAI', '/api/ai/screen', 'gpt-4o-mini', 'Score and rank candidates', true),
  ('Interview Analyzer', 'OpenAI', '/api/ai/analyze', 'gpt-4o', 'Analyze interview responses', false),
  ('Proctoring Vision', 'Custom', '/api/proctoring', 'YOLOv8', 'Detect proctoring violations', true)
ON CONFLICT DO NOTHING;
