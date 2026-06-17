-- ============================================================
-- Company Onboarding Extensions
-- Adds all detailed onboarding, legal, HR config, branding,
-- security, and admin notes columns to companies
-- ============================================================

-- Section 1: Basic Info Extensions
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_name VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS display_name VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS industry_other VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS employee_count VARCHAR(30);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS year_established INTEGER;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS website VARCHAR(500);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS company_description TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS headquarters_city VARCHAR(100);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS headquarters_country VARCHAR(100);

-- Section 2: Primary Contact & Communication
ALTER TABLE companies ADD COLUMN IF NOT EXISTS primary_admin_name VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS primary_admin_email VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS primary_admin_phone VARCHAR(30);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS alternate_contact_email VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS alternate_contact_phone VARCHAR(30);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS official_company_email VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS support_hr_email VARCHAR(255);

-- Section 3: Address & Location
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registered_address TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registered_city VARCHAR(100);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registered_state VARCHAR(100);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registered_country VARCHAR(100);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS office_locations JSONB DEFAULT '[]';

-- Section 4: Legal & Compliance
ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_number VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pan_number VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS cin_number VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_entity_type VARCHAR(100);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS incorporation_date DATE;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS company_documents JSONB DEFAULT '[]';

-- Section 5: HR & Assessment Configuration
ALTER TABLE companies ADD COLUMN IF NOT EXISTS assessment_validity_days INTEGER DEFAULT 30;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS candidate_attempts_allowed INTEGER DEFAULT 1;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS question_bank_privacy VARCHAR(50) DEFAULT 'locked';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS auto_generate_admin_account BOOLEAN DEFAULT true;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS allowed_assessment_types JSONB DEFAULT '["mcq","coding"]';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS default_assessment_language VARCHAR(30) DEFAULT 'english';

-- Section 7: Branding & Customisation
ALTER TABLE companies ADD COLUMN IF NOT EXISTS brand_color_primary VARCHAR(9);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS brand_color_secondary VARCHAR(9);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS candidate_portal_logo_url VARCHAR(500);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS custom_email_signature TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS custom_domain VARCHAR(255);

-- Section 8: Security & Access
ALTER TABLE companies ADD COLUMN IF NOT EXISTS enforce_2fa BOOLEAN DEFAULT false;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS ip_whitelisting JSONB DEFAULT '[]';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS data_retention_days INTEGER DEFAULT 365;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sso_enabled BOOLEAN DEFAULT false;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sso_provider VARCHAR(50);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sso_config JSONB DEFAULT '{}';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS api_access_enabled BOOLEAN DEFAULT false;

-- Section 9: Internal Notes
ALTER TABLE companies ADD COLUMN IF NOT EXISTS internal_notes TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS onboarding_status VARCHAR(30) DEFAULT 'draft';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS onboarding_completed_by VARCHAR(255);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS onboarding_date TIMESTAMP WITH TIME ZONE;
