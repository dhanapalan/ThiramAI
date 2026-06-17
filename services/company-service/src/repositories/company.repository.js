const { db } = require("/app/shared/database/postgres");

const FIELD_MAP = {
  name: "name",
  slug: "slug",
  logoUrl: "logo_url",
  domain: "domain",
  industry: "industry",
  legalName: "legal_name",
  displayName: "display_name",
  industryOther: "industry_other",
  employeeCount: "employee_count",
  yearEstablished: "year_established",
  website: "website",
  companyDescription: "company_description",
  headquartersCity: "headquarters_city",
  headquartersCountry: "headquarters_country",
  primaryAdminName: "primary_admin_name",
  primaryAdminEmail: "primary_admin_email",
  primaryAdminPhone: "primary_admin_phone",
  alternateContactEmail: "alternate_contact_email",
  alternateContactPhone: "alternate_contact_phone",
  officialCompanyEmail: "official_company_email",
  supportHrEmail: "support_hr_email",
  registeredAddress: "registered_address",
  registeredCity: "registered_city",
  registeredState: "registered_state",
  registeredCountry: "registered_country",
  officeLocations: "office_locations",
  gstNumber: "gst_number",
  panNumber: "pan_number",
  cinNumber: "cin_number",
  legalEntityType: "legal_entity_type",
  incorporationDate: "incorporation_date",
  companyDocuments: "company_documents",
  assessmentValidityDays: "assessment_validity_days",
  candidateAttemptsAllowed: "candidate_attempts_allowed",
  questionBankPrivacy: "question_bank_privacy",
  autoGenerateAdminAccount: "auto_generate_admin_account",
  allowedAssessmentTypes: "allowed_assessment_types",
  defaultAssessmentLanguage: "default_assessment_language",
  isActive: "is_active",
  subscriptionPlan: "subscription_plan",
  subscriptionStatus: "subscription_status",
  subscriptionStartsAt: "subscription_starts_at",
  subscriptionEndsAt: "subscription_ends_at",
  trialEndsAt: "trial_ends_at",
  billingCycle: "billing_cycle",
  billingEmail: "billing_email",
  billingAddress: "billing_address",
  paymentMethodReference: "payment_method_reference",
  totalUserSeats: "total_user_seats",
  pricePerMonth: "price_per_month",
  brandColorPrimary: "brand_color_primary",
  brandColorSecondary: "brand_color_secondary",
  candidatePortalLogoUrl: "candidate_portal_logo_url",
  customEmailSignature: "custom_email_signature",
  customDomain: "custom_domain",
  enforce2FA: "enforce_2fa",
  ipWhitelisting: "ip_whitelisting",
  dataRetentionDays: "data_retention_days",
  ssoEnabled: "sso_enabled",
  ssoProvider: "sso_provider",
  ssoConfig: "sso_config",
  apiAccessEnabled: "api_access_enabled",
  internalNotes: "internal_notes",
  onboardingStatus: "onboarding_status",
  onboardingCompletedBy: "onboarding_completed_by",
  onboardingDate: "onboarding_date",
  tagline: "tagline",
  currency: "currency",
  preferredCategories: "preferred_categories",
};

const FULL_SELECT = `
  SELECT c.id, c.name, c.slug, c.logo_url, c.domain, c.industry, c.legal_name, c.display_name,
         c.industry_other, c.employee_count, c.year_established, c.website, c.company_description,
         c.headquarters_city, c.headquarters_country, c.primary_admin_name, c.primary_admin_email,
         c.primary_admin_phone, c.alternate_contact_email, c.alternate_contact_phone,
         c.official_company_email, c.support_hr_email, c.registered_address, c.registered_city,
         c.registered_state, c.registered_country, c.office_locations, c.gst_number, c.pan_number,
         c.cin_number, c.legal_entity_type, c.incorporation_date, c.company_documents,
         c.assessment_validity_days, c.candidate_attempts_allowed, c.question_bank_privacy,
         c.auto_generate_admin_account, c.allowed_assessment_types, c.default_assessment_language,
         c.is_active, c.created_at, c.updated_at, c.subscription_plan, c.subscription_status,
         c.subscription_starts_at, c.subscription_ends_at, c.trial_ends_at, c.billing_cycle,
         c.billing_email, c.billing_address, c.payment_method_reference, c.total_user_seats,
         c.price_per_month, c.brand_color_primary, c.brand_color_secondary,
         c.candidate_portal_logo_url, c.custom_email_signature, c.custom_domain, c.enforce_2fa,
         c.ip_whitelisting, c.data_retention_days, c.sso_enabled, c.sso_provider, c.sso_config,
         c.api_access_enabled, c.internal_notes, c.onboarding_status, c.onboarding_completed_by,
         c.onboarding_date, c.tagline, c.currency, c.preferred_categories,
         (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count
  FROM companies c
`;

const mapCompany = (c) => ({
  id: c.id,
  name: c.name,
  slug: c.slug,
  logoUrl: c.logo_url,
  domain: c.domain,
  industry: c.industry,
  legalName: c.legal_name,
  displayName: c.display_name || c.name,
  industryOther: c.industry_other,
  employeeCount: c.employee_count,
  yearEstablished: c.year_established,
  website: c.website,
  companyDescription: c.company_description,
  headquartersCity: c.headquarters_city,
  headquartersCountry: c.headquarters_country,
  primaryAdminName: c.primary_admin_name,
  primaryAdminEmail: c.primary_admin_email,
  primaryAdminPhone: c.primary_admin_phone,
  alternateContactEmail: c.alternate_contact_email,
  alternateContactPhone: c.alternate_contact_phone,
  officialCompanyEmail: c.official_company_email,
  supportHrEmail: c.support_hr_email,
  registeredAddress: c.registered_address,
  registeredCity: c.registered_city,
  registeredState: c.registered_state,
  registeredCountry: c.registered_country,
  officeLocations: c.office_locations || [],
  gstNumber: c.gst_number,
  panNumber: c.pan_number,
  cinNumber: c.cin_number,
  legalEntityType: c.legal_entity_type,
  incorporationDate: c.incorporation_date,
  companyDocuments: c.company_documents || [],
  assessmentValidityDays: c.assessment_validity_days,
  candidateAttemptsAllowed: c.candidate_attempts_allowed,
  questionBankPrivacy: c.question_bank_privacy,
  autoGenerateAdminAccount: c.auto_generate_admin_account,
  allowedAssessmentTypes: c.allowed_assessment_types || [],
  defaultAssessmentLanguage: c.default_assessment_language,
  isActive: c.is_active,
  createdAt: c.created_at,
  updatedAt: c.updated_at,
  userCount: Number.parseInt(c.user_count || 0, 10),
  subscriptionPlan: c.subscription_plan,
  subscriptionStatus: c.subscription_status,
  subscriptionStartsAt: c.subscription_starts_at,
  subscriptionEndsAt: c.subscription_ends_at,
  trialEndsAt: c.trial_ends_at,
  billingCycle: c.billing_cycle,
  billingEmail: c.billing_email,
  billingAddress: c.billing_address,
  paymentMethodReference: c.payment_method_reference,
  totalUserSeats: c.total_user_seats,
  pricePerMonth: c.price_per_month === null || c.price_per_month === undefined ? null : Number(c.price_per_month),
  brandColorPrimary: c.brand_color_primary,
  brandColorSecondary: c.brand_color_secondary,
  candidatePortalLogoUrl: c.candidate_portal_logo_url,
  customEmailSignature: c.custom_email_signature,
  customDomain: c.custom_domain,
  enforce2FA: c.enforce_2fa,
  ipWhitelisting: c.ip_whitelisting || [],
  dataRetentionDays: c.data_retention_days,
  ssoEnabled: c.sso_enabled,
  ssoProvider: c.sso_provider,
  ssoConfig: c.sso_config || {},
  apiAccessEnabled: c.api_access_enabled,
  internalNotes: c.internal_notes,
  onboardingStatus: c.onboarding_status,
  onboardingCompletedBy: c.onboarding_completed_by,
  onboardingDate: c.onboarding_date,
  tagline: c.tagline,
  currency: c.currency,
  preferredCategories: c.preferred_categories || [],
});

const buildMutation = (data) => {
  const keys = Object.keys(FIELD_MAP).filter((key) => data[key] !== undefined);
  return {
    keys,
    columns: keys.map((key) => FIELD_MAP[key]),
    params: keys.map((key) => data[key]),
  };
};

exports.findAll = async () => {
  const { rows } = await db.query(
    `SELECT c.id, c.name, c.slug, c.logo_url, c.domain, c.industry, c.legal_name, c.display_name,
            c.employee_count, c.primary_admin_name, c.primary_admin_email, c.onboarding_status,
            c.is_active, c.created_at, c.updated_at, c.subscription_plan, c.subscription_status,
            c.subscription_starts_at, c.subscription_ends_at, c.trial_ends_at,
            (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count
     FROM companies c
     ORDER BY c.created_at DESC`
  );
  return rows.map(mapCompany);
};

exports.findById = async (id) => {
  const { rows } = await db.query(`${FULL_SELECT} WHERE c.id = $1`, [id]);
  return rows[0] ? mapCompany(rows[0]) : null;
};

exports.findBySlug = async (slug) => {
  const { rows } = await db.query("SELECT id FROM companies WHERE slug = $1 LIMIT 1", [slug]);
  return rows[0] || null;
};

exports.create = async (data) => {
  const { columns, params } = buildMutation(data);
  const { rows } = await db.query(
    `INSERT INTO companies (${columns.join(", ")})
     VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")})
     RETURNING id`,
    params
  );
  return exports.findById(rows[0].id);
};

exports.update = async (id, data) => {
  const { columns, params } = buildMutation(data);
  const sets = ["updated_at = NOW()"];

  columns.forEach((column, index) => {
    sets.push(`${column} = $${index + 1}`);
  });

  params.push(id);

  const { rows } = await db.query(
    `UPDATE companies
     SET ${sets.join(", ")}
     WHERE id = $${params.length}
     RETURNING id`,
    params
  );

  return rows[0] ? exports.findById(rows[0].id) : null;
};

exports.findCompanyRoleId = async (roleName) => {
  const { rows } = await db.query(
    "SELECT id FROM roles WHERE name = $1 AND scope = 'company' LIMIT 1",
    [roleName]
  );
  return rows[0]?.id || null;
};

exports.findUserByEmailAndCompany = async (email, companyId) => {
  const { rows } = await db.query(
    "SELECT id FROM users WHERE email = $1 AND company_id = $2 LIMIT 1",
    [email, companyId]
  );
  return rows[0] || null;
};

exports.findPendingInvitation = async (email, companyId) => {
  const { rows } = await db.query(
    `SELECT id, token, expires_at
     FROM user_invitations
     WHERE email = $1 AND company_id = $2 AND status = 'pending' AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [email, companyId]
  );
  return rows[0] || null;
};

exports.createInvitation = async ({ companyId, email, roleId, invitedBy, token, expiresAt }) => {
  const { rows } = await db.query(
    `INSERT INTO user_invitations (company_id, email, role_id, invited_by, token, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [companyId, email, roleId, invitedBy, token, expiresAt]
  );
  return rows[0];
};

exports.auditLog = async (userId, action, resource, resourceId, ip, metadata) => {
  await db.query(
    `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, action, resource, resourceId, ip, metadata ? JSON.stringify(metadata) : null]
  );
};
