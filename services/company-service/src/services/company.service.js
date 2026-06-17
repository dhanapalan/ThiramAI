const crypto = require("crypto");
const repo = require("../repositories/company.repository");

const SUBSCRIPTION_PLANS = new Set([
  "free",
  "trial",
  "free_trial",
  "starter",
  "professional",
  "basic",
  "pro",
  "enterprise",
  "custom",
]);
const SUBSCRIPTION_STATUSES = new Set(["trial", "active", "past_due", "cancelled", "expired"]);
const ONBOARDING_STATUSES = new Set(["draft", "in_progress", "completed", "suspended"]);
const BILLING_CYCLES = new Set(["monthly", "quarterly", "yearly"]);
const QUESTION_BANK_PRIVACY = new Set(["locked", "admin_hr_only", "company_private"]);
const ASSESSMENT_ROLE = "hr";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

const badRequest = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
};

const normalizeOptional = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return value;
};

const normalizeString = (value) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined || normalized === null) return normalized;
  return String(normalized).trim();
};

const normalizeEmail = (value, fieldName) => {
  const normalized = normalizeString(value);
  if (normalized === undefined || normalized === null) return normalized;
  const email = normalized.toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw badRequest(`${fieldName} must be a valid email`);
  }
  return email;
};

const normalizeInteger = (value, fieldName, { min, max } = {}) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined || normalized === null) return normalized;
  const parsed = Number.parseInt(String(normalized), 10);
  if (Number.isNaN(parsed)) {
    throw badRequest(`${fieldName} must be a valid integer`);
  }
  if (min !== undefined && parsed < min) {
    throw badRequest(`${fieldName} must be at least ${min}`);
  }
  if (max !== undefined && parsed > max) {
    throw badRequest(`${fieldName} must be at most ${max}`);
  }
  return parsed;
};

const normalizeDecimal = (value, fieldName, { min } = {}) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined || normalized === null) return normalized;
  const parsed = Number.parseFloat(String(normalized));
  if (Number.isNaN(parsed)) {
    throw badRequest(`${fieldName} must be a valid number`);
  }
  if (min !== undefined && parsed < min) {
    throw badRequest(`${fieldName} must be at least ${min}`);
  }
  return parsed.toFixed(2);
};

const normalizeBoolean = (value, fieldName) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw badRequest(`${fieldName} must be true or false`);
};

const normalizeUrl = (value, fieldName, { allowDataImage = false } = {}) => {
  const normalized = normalizeString(value);
  if (normalized === undefined || normalized === null) return normalized;
  if (allowDataImage && normalized.startsWith("data:image/")) {
    return normalized;
  }

  try {
    const url = new URL(normalized.startsWith("http") ? normalized : `https://${normalized}`);
    return url.toString();
  } catch {
    throw badRequest(`${fieldName} must be a valid URL`);
  }
};

const normalizeDate = (value, fieldName) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined || normalized === null) return normalized;

  if (Number.isNaN(Date.parse(normalized))) {
    throw badRequest(`${fieldName} must be a valid date`);
  }

  return normalized;
};

const normalizeStringArray = (value, fieldName) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined) return undefined;
  if (normalized === null) return [];
  if (!Array.isArray(normalized)) {
    throw badRequest(`${fieldName} must be an array`);
  }

  return normalized
    .map((entry) => normalizeString(entry))
    .filter(Boolean);
};

const normalizeOfficeLocations = (value) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined) return undefined;
  if (normalized === null) return [];
  if (!Array.isArray(normalized)) {
    throw badRequest("officeLocations must be an array");
  }

  return normalized
    .map((location) => ({
      officeName: normalizeString(location?.officeName) || "",
      address: normalizeString(location?.address) || "",
      city: normalizeString(location?.city) || "",
      country: normalizeString(location?.country) || "",
    }))
    .filter((location) => Object.values(location).some(Boolean));
};

const normalizeCompanyDocuments = (value) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined) return undefined;
  if (normalized === null) return [];
  if (!Array.isArray(normalized)) {
    throw badRequest("companyDocuments must be an array");
  }

  return normalized
    .map((document) => ({
      category: normalizeString(document?.category) || "supporting_document",
      name: normalizeString(document?.name) || "",
      type: normalizeString(document?.type) || "",
      size: normalizeInteger(document?.size, "companyDocuments.size", { min: 0 }) || 0,
      uploadedAt: normalizeDate(
        document?.uploadedAt || new Date().toISOString(),
        "companyDocuments.uploadedAt"
      ),
    }))
    .filter((document) => document.name);
};

const normalizeSSOConfig = (value) => {
  const normalized = normalizeOptional(value);
  if (normalized === undefined) return undefined;
  if (normalized === null) return {};
  if (typeof normalized !== "object" || Array.isArray(normalized)) {
    throw badRequest("ssoConfig must be an object");
  }

  return {
    clientId: normalizeString(normalized.clientId) || "",
    tenantId: normalizeString(normalized.tenantId) || "",
    metadataUrl: normalizeUrl(normalized.metadataUrl, "ssoConfig.metadataUrl") || "",
    domainHint: normalizeString(normalized.domainHint) || "",
  };
};

const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

const defaultDraftName = () => `Draft Company ${new Date().toISOString().slice(0, 10)}`;

const validateCompleteFields = (payload, currentCompany) => {
  const effective = { ...(currentCompany || {}), ...payload };
  const required = [
    ["legalName", "Legal name"],
    ["displayName", "Display name"],
    ["industry", "Industry"],
    ["employeeCount", "Company size"],
    ["primaryAdminName", "Primary admin name"],
    ["primaryAdminEmail", "Primary admin email"],
    ["registeredAddress", "Registered office address"],
    ["registeredCity", "Registered city"],
    ["registeredState", "Registered state"],
    ["registeredCountry", "Registered country"],
    ["assessmentValidityDays", "Assessment validity period"],
    ["questionBankPrivacy", "Question bank privacy"],
    ["subscriptionPlan", "Subscription plan"],
    ["subscriptionStartsAt", "Plan start date"],
  ];

  const missing = required
    .filter(([key]) => {
      const value = effective[key];
      return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
    })
    .map(([, label]) => label);

  if (missing.length > 0) {
    throw badRequest(`Complete onboarding requires: ${missing.join(", ")}`);
  }

  if (effective.subscriptionPlan && !["free", "trial", "free_trial"].includes(effective.subscriptionPlan)) {
    if (!effective.billingCycle) {
      throw badRequest("billingCycle is required for paid plans");
    }
  }
};

const sanitizeCompanyPayload = (data, { mode = "draft", isCreate = false, currentCompany, actorEmail }) => {
  const next = {};

  next.name = normalizeString(data.name);
  next.slug = normalizeString(data.slug);
  next.logoUrl = normalizeUrl(data.logoUrl, "logoUrl", { allowDataImage: true });
  next.domain = normalizeString(data.domain);
  next.industry = normalizeString(data.industry);
  next.legalName = normalizeString(data.legalName);
  next.displayName = normalizeString(data.displayName);
  next.industryOther = normalizeString(data.industryOther);
  next.employeeCount = normalizeString(data.employeeCount);
  next.yearEstablished = normalizeInteger(data.yearEstablished, "yearEstablished", { min: 1800, max: 9999 });
  next.website = normalizeUrl(data.website, "website");
  next.companyDescription = normalizeString(data.companyDescription);
  next.headquartersCity = normalizeString(data.headquartersCity);
  next.headquartersCountry = normalizeString(data.headquartersCountry);
  next.primaryAdminName = normalizeString(data.primaryAdminName);
  next.primaryAdminEmail = normalizeEmail(data.primaryAdminEmail, "primaryAdminEmail");
  next.primaryAdminPhone = normalizeString(data.primaryAdminPhone);
  next.alternateContactEmail = normalizeEmail(data.alternateContactEmail, "alternateContactEmail");
  next.alternateContactPhone = normalizeString(data.alternateContactPhone);
  next.officialCompanyEmail = normalizeEmail(data.officialCompanyEmail, "officialCompanyEmail");
  next.supportHrEmail = normalizeEmail(data.supportHrEmail, "supportHrEmail");
  next.registeredAddress = normalizeString(data.registeredAddress);
  next.registeredCity = normalizeString(data.registeredCity);
  next.registeredState = normalizeString(data.registeredState);
  next.registeredCountry = normalizeString(data.registeredCountry);
  next.officeLocations = normalizeOfficeLocations(data.officeLocations);
  next.gstNumber = normalizeString(data.gstNumber);
  next.panNumber = normalizeString(data.panNumber);
  next.cinNumber = normalizeString(data.cinNumber);
  next.legalEntityType = normalizeString(data.legalEntityType);
  next.incorporationDate = normalizeDate(data.incorporationDate, "incorporationDate");
  next.companyDocuments = normalizeCompanyDocuments(data.companyDocuments);
  next.assessmentValidityDays = normalizeInteger(data.assessmentValidityDays, "assessmentValidityDays", { min: 1, max: 365 });
  next.candidateAttemptsAllowed = normalizeInteger(data.candidateAttemptsAllowed, "candidateAttemptsAllowed", { min: 1, max: 20 });
  next.questionBankPrivacy = normalizeString(data.questionBankPrivacy);
  next.autoGenerateAdminAccount = normalizeBoolean(data.autoGenerateAdminAccount, "autoGenerateAdminAccount");
  next.allowedAssessmentTypes = normalizeStringArray(data.allowedAssessmentTypes, "allowedAssessmentTypes");
  next.defaultAssessmentLanguage = normalizeString(data.defaultAssessmentLanguage);
  next.isActive = normalizeBoolean(data.isActive, "isActive");
  next.subscriptionPlan = normalizeString(data.subscriptionPlan);
  next.subscriptionStatus = normalizeString(data.subscriptionStatus);
  next.subscriptionStartsAt = normalizeDate(data.subscriptionStartsAt, "subscriptionStartsAt");
  next.subscriptionEndsAt = normalizeDate(data.subscriptionEndsAt, "subscriptionEndsAt");
  next.trialEndsAt = normalizeDate(data.trialEndsAt, "trialEndsAt");
  next.billingCycle = normalizeString(data.billingCycle);
  next.billingEmail = normalizeEmail(data.billingEmail, "billingEmail");
  next.billingAddress = normalizeString(data.billingAddress);
  next.paymentMethodReference = normalizeString(data.paymentMethodReference);
  next.totalUserSeats = normalizeInteger(data.totalUserSeats, "totalUserSeats", { min: 1 });
  next.pricePerMonth = normalizeDecimal(data.pricePerMonth, "pricePerMonth", { min: 0 });
  next.brandColorPrimary = normalizeString(data.brandColorPrimary);
  next.brandColorSecondary = normalizeString(data.brandColorSecondary);
  next.candidatePortalLogoUrl = normalizeUrl(
    data.candidatePortalLogoUrl,
    "candidatePortalLogoUrl",
    { allowDataImage: true }
  );
  next.customEmailSignature = normalizeString(data.customEmailSignature);
  next.customDomain = normalizeString(data.customDomain);
  next.enforce2FA = normalizeBoolean(data.enforce2FA, "enforce2FA");
  next.ipWhitelisting = normalizeStringArray(data.ipWhitelisting, "ipWhitelisting");
  next.dataRetentionDays = normalizeInteger(data.dataRetentionDays, "dataRetentionDays", { min: 1 });
  next.ssoEnabled = normalizeBoolean(data.ssoEnabled, "ssoEnabled");
  next.ssoProvider = normalizeString(data.ssoProvider);
  next.ssoConfig = normalizeSSOConfig(data.ssoConfig);
  next.apiAccessEnabled = normalizeBoolean(data.apiAccessEnabled, "apiAccessEnabled");
  next.internalNotes = normalizeString(data.internalNotes);
  next.onboardingStatus = normalizeString(data.onboardingStatus);
  next.onboardingCompletedBy = normalizeString(data.onboardingCompletedBy);
  next.onboardingDate = normalizeDate(data.onboardingDate, "onboardingDate");
  next.tagline = normalizeString(data.tagline);
  next.currency = normalizeString(data.currency);
  next.preferredCategories = normalizeStringArray(data.preferredCategories, "preferredCategories");

  if (next.questionBankPrivacy && !QUESTION_BANK_PRIVACY.has(next.questionBankPrivacy)) {
    throw badRequest("questionBankPrivacy must be one of: locked, admin_hr_only, company_private");
  }

  if (next.subscriptionPlan !== undefined && next.subscriptionPlan !== null && !SUBSCRIPTION_PLANS.has(next.subscriptionPlan)) {
    throw badRequest(
      "subscriptionPlan must be one of: free, trial, free_trial, starter, professional, basic, pro, enterprise, custom"
    );
  }

  if (next.subscriptionStatus !== undefined && next.subscriptionStatus !== null && !SUBSCRIPTION_STATUSES.has(next.subscriptionStatus)) {
    throw badRequest("subscriptionStatus must be one of: trial, active, past_due, cancelled, expired");
  }

  if (next.billingCycle !== undefined && next.billingCycle !== null && !BILLING_CYCLES.has(next.billingCycle)) {
    throw badRequest("billingCycle must be one of: monthly, quarterly, yearly");
  }

  if (next.onboardingStatus !== undefined && next.onboardingStatus !== null && !ONBOARDING_STATUSES.has(next.onboardingStatus)) {
    throw badRequest("onboardingStatus must be one of: draft, in_progress, completed, suspended");
  }

  if (next.brandColorPrimary && !HEX_COLOR_RE.test(next.brandColorPrimary)) {
    throw badRequest("brandColorPrimary must be a hex color like #0f172a");
  }

  if (next.brandColorSecondary && !HEX_COLOR_RE.test(next.brandColorSecondary)) {
    throw badRequest("brandColorSecondary must be a hex color like #f97316");
  }

  if (next.subscriptionStartsAt && next.subscriptionEndsAt) {
    const startsAt = new Date(next.subscriptionStartsAt);
    const endsAt = new Date(next.subscriptionEndsAt);
    if (startsAt > endsAt) {
      throw badRequest("subscriptionEndsAt must be after subscriptionStartsAt");
    }
  }

  if (next.slug !== undefined && next.slug !== null && next.slug !== "" && !SLUG_RE.test(next.slug)) {
    throw badRequest("slug must be lowercase alphanumeric with hyphens");
  }

  if (mode === "complete") {
    if (!next.onboardingStatus || next.onboardingStatus === "draft" || next.onboardingStatus === "in_progress") {
      next.onboardingStatus = "completed";
    }
    if (!next.onboardingCompletedBy) {
      next.onboardingCompletedBy = actorEmail || "platform-admin";
    }
    if (!next.onboardingDate) {
      next.onboardingDate = new Date().toISOString();
    }
  }

  if (isCreate) {
    const resolvedName =
      next.displayName ||
      next.legalName ||
      next.name ||
      currentCompany?.displayName ||
      currentCompany?.name ||
      defaultDraftName();

    if (next.displayName === undefined) {
      next.displayName = resolvedName;
    }
    if (next.name === undefined) {
      next.name = resolvedName;
    }
    if (next.slug === undefined || next.slug === null || next.slug === "") {
      next.slug = slugify(resolvedName) || `company-${Date.now()}`;
    }
  } else {
    if (next.displayName !== undefined && next.name === undefined) {
      next.name = next.displayName;
    }
    if (next.name !== undefined && next.displayName === undefined) {
      next.displayName = next.name;
    }
  }

  if (mode === "complete") {
    validateCompleteFields(next, currentCompany);
  }

  Object.keys(next).forEach((key) => {
    if (next[key] === undefined) {
      delete next[key];
    }
  });

  return next;
};

const createCompanySlug = async (preferredSlug) => {
  const base = slugify(preferredSlug) || `company-${Date.now()}`;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const existing = await repo.findBySlug(candidate);
    if (!existing) {
      return candidate;
    }
  }

  throw badRequest("Unable to generate a unique company slug");
};

const ensurePrimaryAdminInvitation = async (company, user) => {
  if (!company.autoGenerateAdminAccount || !company.primaryAdminEmail) {
    return null;
  }

  const existingUser = await repo.findUserByEmailAndCompany(company.primaryAdminEmail, company.id);
  if (existingUser) {
    return null;
  }

  const pendingInvitation = await repo.findPendingInvitation(company.primaryAdminEmail, company.id);
  if (pendingInvitation) {
    return pendingInvitation;
  }

  const roleId = await repo.findCompanyRoleId(ASSESSMENT_ROLE);
  if (!roleId) {
    throw badRequest(`Company role '${ASSESSMENT_ROLE}' is not configured`);
  }

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  return repo.createInvitation({
    companyId: company.id,
    email: company.primaryAdminEmail,
    roleId,
    invitedBy: user.userId,
    token,
    expiresAt,
  });
};

exports.listCompanies = async () => repo.findAll();

exports.createCompany = async (data, user, ip) => {
  const saveMode = data.saveMode === "complete" ? "complete" : "draft";
  const prepared = sanitizeCompanyPayload(data, {
    mode: saveMode,
    isCreate: true,
    actorEmail: user.email || user.userId,
  });
  prepared.slug = await createCompanySlug(prepared.slug || prepared.displayName || prepared.name || prepared.legalName);

  const company = await repo.create(prepared);
  if (saveMode === "complete") {
    await ensurePrimaryAdminInvitation(company, user);
  }

  await repo.auditLog(user.userId, "create_company", "companies", company.id, ip, {
    saveMode,
    onboardingStatus: company.onboardingStatus,
  });
  return company;
};

exports.getCompanyById = async (id) => repo.findById(id);

exports.updateCompany = async (id, data, user, ip) => {
  const currentCompany = await repo.findById(id);
  if (!currentCompany) {
    return null;
  }

  const saveMode = data.saveMode === "complete" ? "complete" : "draft";
  const validated = sanitizeCompanyPayload(data, {
    mode: saveMode,
    currentCompany,
    actorEmail: user.email || user.userId,
  });

  const company = await repo.update(id, validated);
  if (company) {
    if (saveMode === "complete") {
      await ensurePrimaryAdminInvitation(company, user);
    }
    await repo.auditLog(user.userId, "update_company", "companies", id, ip, {
      saveMode,
      updatedFields: Object.keys(validated),
      onboardingStatus: company.onboardingStatus,
    });
  }
  return company;
};

exports.inviteUser = async (companyId, email, roleId, user) => {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return repo.createInvitation({ companyId, email, roleId, invitedBy: user.userId, token, expiresAt });
};

exports.getSettings = async (companyId) => {
  const company = await repo.findById(companyId);
  if (!company) return null;
  return {
    id: company.id,
    name: company.displayName || company.name,
    domain: company.domain,
    industry: company.industry,
    logoUrl: company.logoUrl,
  };
};

exports.updateSettings = async (companyId, data) => repo.update(companyId, data);
