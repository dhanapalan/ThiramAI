/**
 * Company model schema (documentation only — enforced by DB).
 *
 * companies:
 *   id          UUID PK
 *   name        VARCHAR(255)
 *   slug        VARCHAR(100) UNIQUE
 *   domain      VARCHAR(255)
 *   industry    VARCHAR(150)
 *   logo_url    TEXT
 *   legal_name               VARCHAR(255)
 *   display_name             VARCHAR(255)
 *   industry_other           VARCHAR(150)
 *   employee_count           VARCHAR(20)
 *   year_established         SMALLINT
 *   website                  VARCHAR(255)
 *   company_description      TEXT
 *   headquarters_city        VARCHAR(100)
 *   headquarters_country     VARCHAR(100)
 *   primary_admin_name       VARCHAR(255)
 *   primary_admin_email      VARCHAR(255)
 *   primary_admin_phone      VARCHAR(30)
 *   alternate_contact_email  VARCHAR(255)
 *   alternate_contact_phone  VARCHAR(30)
 *   official_company_email   VARCHAR(255)
 *   support_hr_email         VARCHAR(255)
 *   registered_address       TEXT
 *   registered_city          VARCHAR(100)
 *   registered_state         VARCHAR(100)
 *   registered_country       VARCHAR(100)
 *   office_locations         JSONB
 *   gst_number               VARCHAR(50)
 *   pan_number               VARCHAR(50)
 *   cin_number               VARCHAR(50)
 *   legal_entity_type        VARCHAR(100)
 *   incorporation_date       DATE
 *   company_documents        JSONB
 *   assessment_validity_days INTEGER
 *   candidate_attempts_allowed INTEGER
 *   question_bank_privacy    VARCHAR(50)
 *   auto_generate_admin_account BOOLEAN
 *   allowed_assessment_types JSONB
 *   default_assessment_language VARCHAR(50)
 *   is_active   BOOLEAN
 *   subscription_plan       VARCHAR(50)
 *   subscription_status     VARCHAR(50)
 *   subscription_starts_at  TIMESTAMPTZ
 *   subscription_ends_at    TIMESTAMPTZ
 *   trial_ends_at           TIMESTAMPTZ
 *   billing_cycle           VARCHAR(30)
 *   billing_email           VARCHAR(255)
 *   billing_address         TEXT
 *   payment_method_reference VARCHAR(255)
 *   total_user_seats        INTEGER
 *   price_per_month         NUMERIC(12,2)
 *   brand_color_primary     VARCHAR(7)
 *   brand_color_secondary   VARCHAR(7)
 *   candidate_portal_logo_url TEXT
 *   custom_email_signature  TEXT
 *   custom_domain           VARCHAR(255)
 *   enforce_2fa             BOOLEAN
 *   ip_whitelisting         JSONB
 *   data_retention_days     INTEGER
 *   sso_enabled             BOOLEAN
 *   sso_provider            VARCHAR(50)
 *   sso_config              JSONB
 *   api_access_enabled      BOOLEAN
 *   internal_notes          TEXT
 *   onboarding_status       VARCHAR(30)
 *   onboarding_completed_by VARCHAR(255)
 *   onboarding_date         TIMESTAMPTZ
 *   created_at  TIMESTAMPTZ
 *   updated_at  TIMESTAMPTZ
 */
module.exports = {};
