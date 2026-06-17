"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";

/* ─── Dropdown configs ─── */
const INDUSTRY_OPTIONS = [
  "Software / IT", "Healthcare", "Finance / Banking", "Manufacturing",
  "Education", "Retail / E-Commerce", "Consulting", "Telecom",
  "Real Estate", "Media / Entertainment", "Government", "Others",
];
const EMPLOYEE_SIZES = ["1-50", "51-200", "201-500", "501-2000", "2000+"];
const PLAN_OPTIONS = [
  { v: "", l: "No plan assigned" }, { v: "free", l: "Free" },
  { v: "starter", l: "Starter" }, { v: "professional", l: "Professional" },
  { v: "enterprise", l: "Enterprise" },
];
const BILLING_STATUS = [
  { v: "", l: "No billing status" }, { v: "trial", l: "Trial / Demo" },
  { v: "active", l: "Active" }, { v: "past_due", l: "Past due" },
  { v: "cancelled", l: "Cancelled" }, { v: "expired", l: "Expired" },
];
const BILLING_CYCLES = ["monthly", "quarterly", "yearly"];
const ENTITY_TYPES = [
  "Private Ltd", "LLP", "Public Ltd", "Partnership", "Sole Proprietorship", "Others",
];
const ASSESSMENT_TYPES = ["mcq", "coding", "descriptive", "psychometric", "video_interview"];
const ONBOARDING_STATUSES = ["draft", "in_progress", "completed", "suspended"];
const SECTION_NAMES = [
  "Basic Info", "Contact", "Address", "Legal", "HR Setup", "Billing", "Branding", "Security", "Notes", "Team", "Streams",
];

const COMPANY_ROLES = [
  { value: "recruiter", label: "Recruiter" },
  { value: "hr",        label: "HR" },
  { value: "manager",   label: "Hiring Manager" },
  { value: "engineer",  label: "Technical Interviewer" },
  { value: "cxo",       label: "Executive (read-only)" },
];

/* ─── Helpers ─── */
const cls =
  "w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white placeholder-gray-500 shadow-inner backdrop-blur-sm transition-all focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500";
const lbl = "mb-2 block text-xs font-semibold uppercase tracking-wider text-gray-400";
const toDate = (v?: string | null) => (v ? v.slice(0, 10) : "");

/* ─── Types ─── */
interface CompanyForm {
  [key: string]: any;
  name: string; slug: string; legalName: string; displayName: string;
  industry: string; industryOther: string; employeeCount: string; yearEstablished: string;
  website: string; logoUrl: string; companyDescription: string; headquartersCity: string;
  headquartersCountry: string; primaryAdminName: string; primaryAdminEmail: string;
  primaryAdminPhone: string; alternateContactEmail: string; alternateContactPhone: string;
  officialCompanyEmail: string; supportHrEmail: string; registeredAddress: string;
  registeredCity: string; registeredState: string; registeredCountry: string;
  gstNumber: string; panNumber: string; cinNumber: string; legalEntityType: string;
  incorporationDate: string; assessmentValidityDays: string; candidateAttemptsAllowed: string;
  questionBankPrivacy: string; autoGenerateAdminAccount: boolean; defaultAssessmentLanguage: string;
  subscriptionPlan: string; subscriptionStatus: string; subscriptionStartsAt: string;
  subscriptionEndsAt: string; trialEndsAt: string; billingCycle: string; billingEmail: string;
  billingAddress: string; paymentMethodReference: string; totalUserSeats: string; pricePerMonth: string;
  brandColorPrimary: string; brandColorSecondary: string; candidatePortalLogoUrl: string;
  customEmailSignature: string; customDomain: string; enforce2FA: boolean; dataRetentionDays: string;
  ssoEnabled: boolean; ssoProvider: string; apiAccessEnabled: boolean;
  internalNotes: string; onboardingStatus: string;
  domain: string;
  preferredCategories: string[];
}

const BLANK: CompanyForm = {
  name: "", slug: "", legalName: "", displayName: "", industry: "", industryOther: "",
  employeeCount: "", yearEstablished: "", website: "", logoUrl: "", companyDescription: "",
  headquartersCity: "", headquartersCountry: "", primaryAdminName: "", primaryAdminEmail: "",
  primaryAdminPhone: "", alternateContactEmail: "", alternateContactPhone: "",
  officialCompanyEmail: "", supportHrEmail: "", registeredAddress: "", registeredCity: "",
  registeredState: "", registeredCountry: "", gstNumber: "", panNumber: "", cinNumber: "",
  legalEntityType: "", incorporationDate: "", assessmentValidityDays: "30",
  candidateAttemptsAllowed: "1", questionBankPrivacy: "locked", autoGenerateAdminAccount: true,
  defaultAssessmentLanguage: "english", subscriptionPlan: "", subscriptionStatus: "",
  subscriptionStartsAt: "", subscriptionEndsAt: "", trialEndsAt: "", billingCycle: "monthly",
  billingEmail: "", billingAddress: "", paymentMethodReference: "", totalUserSeats: "50",
  pricePerMonth: "", brandColorPrimary: "#6d28d9", brandColorSecondary: "#4f46e5",
  candidatePortalLogoUrl: "", customEmailSignature: "", customDomain: "", enforce2FA: false,
  dataRetentionDays: "365", ssoEnabled: false, ssoProvider: "", apiAccessEnabled: false,
  internalNotes: "", onboardingStatus: "draft", domain: "",
  preferredCategories: [],
};

function mapApiToForm(d: any): CompanyForm {
  return {
    name: d.name || "", slug: d.slug || "", legalName: d.legalName || "",
    displayName: d.displayName || d.name || "", industry: d.industry || "", industryOther: d.industryOther || "",
    employeeCount: d.employeeCount || "", yearEstablished: d.yearEstablished?.toString() || "",
    website: d.website || "", logoUrl: d.logoUrl || "", companyDescription: d.companyDescription || "",
    headquartersCity: d.headquartersCity || "", headquartersCountry: d.headquartersCountry || "",
    primaryAdminName: d.primaryAdminName || "", primaryAdminEmail: d.primaryAdminEmail || "",
    primaryAdminPhone: d.primaryAdminPhone || "", alternateContactEmail: d.alternateContactEmail || "",
    alternateContactPhone: d.alternateContactPhone || "", officialCompanyEmail: d.officialCompanyEmail || "",
    supportHrEmail: d.supportHrEmail || "", registeredAddress: d.registeredAddress || "",
    registeredCity: d.registeredCity || "", registeredState: d.registeredState || "",
    registeredCountry: d.registeredCountry || "", gstNumber: d.gstNumber || "", panNumber: d.panNumber || "",
    cinNumber: d.cinNumber || "", legalEntityType: d.legalEntityType || "",
    incorporationDate: toDate(d.incorporationDate), assessmentValidityDays: (d.assessmentValidityDays ?? 30).toString(),
    candidateAttemptsAllowed: (d.candidateAttemptsAllowed ?? 1).toString(),
    questionBankPrivacy: d.questionBankPrivacy || "locked",
    autoGenerateAdminAccount: d.autoGenerateAdminAccount ?? true,
    defaultAssessmentLanguage: d.defaultAssessmentLanguage || "english",
    subscriptionPlan: d.subscriptionPlan || "", subscriptionStatus: d.subscriptionStatus || "",
    subscriptionStartsAt: toDate(d.subscriptionStartsAt), subscriptionEndsAt: toDate(d.subscriptionEndsAt),
    trialEndsAt: toDate(d.trialEndsAt), billingCycle: d.billingCycle || "monthly",
    billingEmail: d.billingEmail || "", billingAddress: d.billingAddress || "",
    paymentMethodReference: d.paymentMethodReference || "", totalUserSeats: (d.totalUserSeats ?? 50).toString(),
    pricePerMonth: d.pricePerMonth?.toString() || "", brandColorPrimary: d.brandColorPrimary || "#6d28d9",
    brandColorSecondary: d.brandColorSecondary || "#4f46e5", candidatePortalLogoUrl: d.candidatePortalLogoUrl || "",
    customEmailSignature: d.customEmailSignature || "", customDomain: d.customDomain || "",
    enforce2FA: d.enforce2FA ?? false, dataRetentionDays: (d.dataRetentionDays ?? 365).toString(),
    ssoEnabled: d.ssoEnabled ?? false, ssoProvider: d.ssoProvider || "",
    apiAccessEnabled: d.apiAccessEnabled ?? false, internalNotes: d.internalNotes || "",
    onboardingStatus: d.onboardingStatus || "draft", domain: d.domain || "",
    preferredCategories: d.preferredCategories ?? [],
  };
}

function mapFormToApi(f: CompanyForm) {
  const nullable = (v: string) => v || null;
  const numOrNull = (v: string) => (v ? Number(v) : null);
  return {
    ...f,
    yearEstablished: numOrNull(f.yearEstablished),
    assessmentValidityDays: Number(f.assessmentValidityDays) || 30,
    candidateAttemptsAllowed: Number(f.candidateAttemptsAllowed) || 1,
    totalUserSeats: Number(f.totalUserSeats) || 50,
    pricePerMonth: numOrNull(f.pricePerMonth),
    dataRetentionDays: Number(f.dataRetentionDays) || 365,
    subscriptionPlan: nullable(f.subscriptionPlan),
    subscriptionStatus: nullable(f.subscriptionStatus),
    subscriptionStartsAt: nullable(f.subscriptionStartsAt),
    subscriptionEndsAt: nullable(f.subscriptionEndsAt),
    trialEndsAt: nullable(f.trialEndsAt),
    incorporationDate: nullable(f.incorporationDate),
    industryOther: f.industry === "Others" ? f.industryOther : null,
    ssoProvider: f.ssoEnabled ? f.ssoProvider : null,
  };
}

/* ─── Page Component ─── */
export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [company, setCompany] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [activeSection, setActiveSection] = useState(0);
  const [form, setForm] = useState<CompanyForm>(BLANK);

  // Job stream / categories state
  const [allCategories, setAllCategories] = useState<{ id: string; name: string; slug: string; icon?: string }[]>([]);

  // Team management state
  const [teamUsers, setTeamUsers] = useState<any[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [showAddUser, setShowAddUser] = useState(false);
  const [addForm, setAddForm] = useState({ firstName: "", lastName: "", email: "", password: "", phone: "", roleName: "recruiter" });
  const [addSaving, setAddSaving] = useState(false);
  const [teamMsg, setTeamMsg] = useState("");
  const [teamErr, setTeamErr] = useState("");

  const set = (key: string, value: any) => setForm((p) => ({ ...p, [key]: value }));
  const toggleCategory = (slug: string) =>
    setForm((p) => ({
      ...p,
      preferredCategories: p.preferredCategories.includes(slug)
        ? p.preferredCategories.filter((s) => s !== slug)
        : [...p.preferredCategories, slug],
    }));

  useEffect(() => {
    api.get<any>(`/companies/${id}`)
      .then((data) => { setCompany(data); setForm(mapApiToForm(data)); })
      .catch(() => setError("Company not found"))
      .finally(() => setLoading(false));
    api.get<any[]>("/admin/job-categories")
      .then((cats) => setAllCategories(cats || []))
      .catch(() => {});
  }, [id]);

  const loadTeam = () => {
    setTeamLoading(true);
    api.get<any>(`/users?companyId=${id}&limit=100`)
      .then((d) => setTeamUsers(d.users || []))
      .catch(() => setTeamErr("Failed to load team"))
      .finally(() => setTeamLoading(false));
  };

  useEffect(() => {
    if (activeSection === 9) loadTeam();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection]);

  const handleAddUser = async () => {
    setAddSaving(true); setTeamErr(""); setTeamMsg("");
    try {
      await api.post("/users/create-direct", { ...addForm, companyId: id });
      setTeamMsg(`User ${addForm.email} created successfully.`);
      setAddForm({ firstName: "", lastName: "", email: "", password: "", phone: "", roleName: "recruiter" });
      setShowAddUser(false);
      loadTeam();
    } catch (e) {
      setTeamErr(e instanceof ApiError ? e.message : "Failed to create user");
    } finally { setAddSaving(false); }
  };

  const handleDeactivate = async (userId: string) => {
    if (!confirm("Deactivate this user?")) return;
    try {
      await api.delete(`/users/${userId}`);
      setTeamUsers(prev => prev.filter(u => u.id !== userId));
    } catch { setTeamErr("Failed to deactivate user"); }
  };

  const handleSave = async () => {
    setError(""); setSuccess(""); setSaving(true);
    try {
      await api.patch(`/companies/${id}`, mapFormToApi(form));
      setSuccess("Company updated successfully");
      const updated = await api.get<any>(`/companies/${id}`);
      setCompany(updated); setForm(mapApiToForm(updated));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update");
    } finally { setSaving(false); }
  };

  if (loading) return (
    <div className="flex h-64 items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-500 border-t-transparent" />
    </div>
  );
  if (!company) return <p className="text-red-400">Company not found</p>;

  /* ─── Section renderers ─── */
  const sections = [
    /* 0 – Basic Info */
    <div key="s0" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>Company Legal Name *</label><input className={cls} value={form.legalName} onChange={(e) => set("legalName", e.target.value)} placeholder="Full registered name" /></div>
        <div><label className={lbl}>Display / Trading Name *</label><input className={cls} value={form.displayName} onChange={(e) => set("displayName", e.target.value)} placeholder="Name shown publicly" /></div>
        <div>
          <label className={lbl}>Industry *</label>
          <select className={cls} value={form.industry} onChange={(e) => set("industry", e.target.value)}>
            <option value="" className="bg-gray-900">Select industry</option>
            {INDUSTRY_OPTIONS.map((o) => <option key={o} value={o} className="bg-gray-900">{o}</option>)}
          </select>
        </div>
        {form.industry === "Others" && (
          <div><label className={lbl}>Specify Industry</label><input className={cls} value={form.industryOther} onChange={(e) => set("industryOther", e.target.value)} placeholder="Your industry" /></div>
        )}
        <div>
          <label className={lbl}>Company Size *</label>
          <select className={cls} value={form.employeeCount} onChange={(e) => set("employeeCount", e.target.value)}>
            <option value="" className="bg-gray-900">Select size</option>
            {EMPLOYEE_SIZES.map((s) => <option key={s} value={s} className="bg-gray-900">{s} employees</option>)}
          </select>
        </div>
        <div><label className={lbl}>Year Established</label><input type="number" className={cls} value={form.yearEstablished} onChange={(e) => set("yearEstablished", e.target.value)} placeholder="2010" /></div>
        <div><label className={lbl}>Website URL</label><input className={cls} value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="https://company.com" /></div>
        <div><label className={lbl}>Logo URL</label><input className={cls} value={form.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} placeholder="https://…/logo.png" /></div>
      </div>
      <div><label className={lbl}>Short Description</label><textarea rows={3} className={cls + " resize-none"} value={form.companyDescription} onChange={(e) => set("companyDescription", e.target.value)} placeholder="2-3 lines about the company" /></div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>Headquarters City</label><input className={cls} value={form.headquartersCity} onChange={(e) => set("headquartersCity", e.target.value)} placeholder="Chennai" /></div>
        <div><label className={lbl}>Headquarters Country</label><input className={cls} value={form.headquartersCountry} onChange={(e) => set("headquartersCountry", e.target.value)} placeholder="India" /></div>
      </div>
    </div>,

    /* 1 – Contact */
    <div key="s1" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>Primary Admin Name *</label><input className={cls} value={form.primaryAdminName} onChange={(e) => set("primaryAdminName", e.target.value)} placeholder="John Doe" /></div>
        <div><label className={lbl}>Primary Admin Email *</label><input type="email" className={cls} value={form.primaryAdminEmail} onChange={(e) => set("primaryAdminEmail", e.target.value)} placeholder="admin@company.com" /></div>
        <div><label className={lbl}>Primary Admin Phone</label><input className={cls} value={form.primaryAdminPhone} onChange={(e) => set("primaryAdminPhone", e.target.value)} placeholder="+91 9876543210" /></div>
        <div><label className={lbl}>Alternate Contact Email</label><input type="email" className={cls} value={form.alternateContactEmail} onChange={(e) => set("alternateContactEmail", e.target.value)} /></div>
        <div><label className={lbl}>Alternate Contact Phone</label><input className={cls} value={form.alternateContactPhone} onChange={(e) => set("alternateContactPhone", e.target.value)} /></div>
        <div><label className={lbl}>Official Company Email</label><input type="email" className={cls} value={form.officialCompanyEmail} onChange={(e) => set("officialCompanyEmail", e.target.value)} placeholder="info@company.com" /></div>
        <div className="md:col-span-2"><label className={lbl}>Support / HR Email</label><input type="email" className={cls} value={form.supportHrEmail} onChange={(e) => set("supportHrEmail", e.target.value)} placeholder="hr@company.com" /></div>
      </div>
    </div>,

    /* 2 – Address */
    <div key="s2" className="space-y-5">
      <div><label className={lbl}>Registered Office Address *</label><textarea rows={2} className={cls + " resize-none"} value={form.registeredAddress} onChange={(e) => set("registeredAddress", e.target.value)} placeholder="Full address with PIN/Zip" /></div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div><label className={lbl}>City *</label><input className={cls} value={form.registeredCity} onChange={(e) => set("registeredCity", e.target.value)} /></div>
        <div><label className={lbl}>State *</label><input className={cls} value={form.registeredState} onChange={(e) => set("registeredState", e.target.value)} /></div>
        <div><label className={lbl}>Country *</label><input className={cls} value={form.registeredCountry} onChange={(e) => set("registeredCountry", e.target.value)} /></div>
      </div>
    </div>,

    /* 3 – Legal */
    <div key="s3" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>GST / VAT / Tax ID</label><input className={cls} value={form.gstNumber} onChange={(e) => set("gstNumber", e.target.value)} /></div>
        <div><label className={lbl}>PAN Number</label><input className={cls} value={form.panNumber} onChange={(e) => set("panNumber", e.target.value)} /></div>
        <div><label className={lbl}>CIN Number</label><input className={cls} value={form.cinNumber} onChange={(e) => set("cinNumber", e.target.value)} /></div>
        <div>
          <label className={lbl}>Legal Entity Type</label>
          <select className={cls} value={form.legalEntityType} onChange={(e) => set("legalEntityType", e.target.value)}>
            <option value="" className="bg-gray-900">Select</option>
            {ENTITY_TYPES.map((t) => <option key={t} value={t} className="bg-gray-900">{t}</option>)}
          </select>
        </div>
        <div><label className={lbl}>Date of Incorporation</label><input type="date" className={cls} value={form.incorporationDate} onChange={(e) => set("incorporationDate", e.target.value)} /></div>
      </div>
    </div>,

    /* 4 – HR Setup */
    <div key="s4" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>Assessment Validity (days) *</label><input type="number" className={cls} value={form.assessmentValidityDays} onChange={(e) => set("assessmentValidityDays", e.target.value)} /></div>
        <div><label className={lbl}>Candidate Attempts Allowed</label><input type="number" className={cls} value={form.candidateAttemptsAllowed} onChange={(e) => set("candidateAttemptsAllowed", e.target.value)} /></div>
        <div>
          <label className={lbl}>Question Bank Privacy *</label>
          <select className={cls} value={form.questionBankPrivacy} onChange={(e) => set("questionBankPrivacy", e.target.value)}>
            <option value="locked" className="bg-gray-900">Locked (Admin/HR only)</option>
            <option value="shared" className="bg-gray-900">Shared across company</option>
          </select>
        </div>
        <div>
          <label className={lbl}>Default Language</label>
          <select className={cls} value={form.defaultAssessmentLanguage} onChange={(e) => set("defaultAssessmentLanguage", e.target.value)}>
            {["english", "tamil", "hindi", "others"].map((l) => <option key={l} value={l} className="bg-gray-900 capitalize">{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className={lbl}>Auto-Generate Admin Account</label>
        <button type="button" onClick={() => set("autoGenerateAdminAccount", !form.autoGenerateAdminAccount)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ${form.autoGenerateAdminAccount ? "bg-gradient-to-r from-violet-500 to-indigo-500" : "bg-gray-700"}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-300 ${form.autoGenerateAdminAccount ? "translate-x-6" : "translate-x-1"}`} />
        </button>
        <span className="ml-3 text-xs text-gray-400">{form.autoGenerateAdminAccount ? "Yes – credentials emailed to Primary Admin" : "No – manual setup"}</span>
      </div>
      <div>
        <label className={lbl}>Allowed Assessment Types</label>
        <div className="flex flex-wrap gap-3">
          {ASSESSMENT_TYPES.map((t) => {
            const label = t.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
            return (
              <label key={t} className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm transition-all hover:border-violet-500/30">
                <input type="checkbox" checked className="accent-violet-500" readOnly />
                <span className="text-gray-300">{label}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>,

    /* 5 – Billing */
    <div key="s5" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div><label className={lbl}>Subscription Plan *</label>
          <select className={cls} value={form.subscriptionPlan} onChange={(e) => set("subscriptionPlan", e.target.value)}>
            {PLAN_OPTIONS.map((o) => <option key={o.v || "e"} value={o.v} className="bg-gray-900">{o.l}</option>)}
          </select>
        </div>
        <div><label className={lbl}>Billing Status</label>
          <select className={cls} value={form.subscriptionStatus} onChange={(e) => set("subscriptionStatus", e.target.value)}>
            {BILLING_STATUS.map((o) => <option key={o.v || "e"} value={o.v} className="bg-gray-900">{o.l}</option>)}
          </select>
        </div>
        <div><label className={lbl}>Plan Start Date *</label><input type="date" className={cls} value={form.subscriptionStartsAt} onChange={(e) => set("subscriptionStartsAt", e.target.value)} /></div>
        <div><label className={lbl}>Plan Expiry Date</label><input type="date" className={cls} value={form.subscriptionEndsAt} onChange={(e) => set("subscriptionEndsAt", e.target.value)} /></div>
        <div><label className={lbl}>Trial Ends</label><input type="date" className={cls} value={form.trialEndsAt} onChange={(e) => set("trialEndsAt", e.target.value)} /></div>
        <div><label className={lbl}>Billing Cycle</label>
          <select className={cls} value={form.billingCycle} onChange={(e) => set("billingCycle", e.target.value)}>
            {BILLING_CYCLES.map((c) => <option key={c} value={c} className="bg-gray-900 capitalize">{c.charAt(0).toUpperCase() + c.slice(1)}</option>)}
          </select>
        </div>
        <div><label className={lbl}>Billing Email</label><input type="email" className={cls} value={form.billingEmail} onChange={(e) => set("billingEmail", e.target.value)} /></div>
        <div><label className={lbl}>Payment Method Reference</label><input className={cls} value={form.paymentMethodReference} onChange={(e) => set("paymentMethodReference", e.target.value)} placeholder="Stripe/Razorpay ID or Manual" /></div>
        <div><label className={lbl}>Total User Seats</label><input type="number" className={cls} value={form.totalUserSeats} onChange={(e) => set("totalUserSeats", e.target.value)} /></div>
        <div><label className={lbl}>Price / Month (₹)</label><input type="number" className={cls} value={form.pricePerMonth} onChange={(e) => set("pricePerMonth", e.target.value)} /></div>
      </div>
      <div><label className={lbl}>Billing Address</label><textarea rows={2} className={cls + " resize-none"} value={form.billingAddress} onChange={(e) => set("billingAddress", e.target.value)} /></div>
    </div>,

    /* 6 – Branding */
    <div key="s6" className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div>
          <label className={lbl}>Primary Brand Color</label>
          <div className="flex items-center gap-3">
            <input type="color" className="h-10 w-10 cursor-pointer rounded-lg border border-white/10 bg-transparent" value={form.brandColorPrimary} onChange={(e) => set("brandColorPrimary", e.target.value)} />
            <input className={cls} value={form.brandColorPrimary} onChange={(e) => set("brandColorPrimary", e.target.value)} />
          </div>
        </div>
        <div>
          <label className={lbl}>Secondary Brand Color</label>
          <div className="flex items-center gap-3">
            <input type="color" className="h-10 w-10 cursor-pointer rounded-lg border border-white/10 bg-transparent" value={form.brandColorSecondary} onChange={(e) => set("brandColorSecondary", e.target.value)} />
            <input className={cls} value={form.brandColorSecondary} onChange={(e) => set("brandColorSecondary", e.target.value)} />
          </div>
        </div>
        <div className="md:col-span-2"><label className={lbl}>Candidate Portal Logo URL</label><input className={cls} value={form.candidatePortalLogoUrl} onChange={(e) => set("candidatePortalLogoUrl", e.target.value)} placeholder="https://…/candidate-logo.png" /></div>
        <div className="md:col-span-2"><label className={lbl}>Custom Domain (tests.company.com)</label><input className={cls} value={form.customDomain} onChange={(e) => set("customDomain", e.target.value)} placeholder="tests.yourcompany.com" /></div>
      </div>
      <div><label className={lbl}>Custom Email Signature</label><textarea rows={4} className={cls + " resize-none"} value={form.customEmailSignature} onChange={(e) => set("customEmailSignature", e.target.value)} placeholder="Rich HTML email signature…" /></div>
    </div>,

    /* 7 – Security */
    <div key="s7" className="space-y-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-4">
          <div><p className="text-sm font-semibold text-white">Enforce 2FA</p><p className="text-xs text-gray-400">Force all company admins</p></div>
          <button type="button" onClick={() => set("enforce2FA", !form.enforce2FA)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ${form.enforce2FA ? "bg-gradient-to-r from-violet-500 to-indigo-500" : "bg-gray-700"}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-300 ${form.enforce2FA ? "translate-x-6" : "translate-x-1"}`} />
          </button>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-4">
          <div><p className="text-sm font-semibold text-white">SSO Integration</p><p className="text-xs text-gray-400">Google / Microsoft / Okta</p></div>
          <button type="button" onClick={() => set("ssoEnabled", !form.ssoEnabled)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ${form.ssoEnabled ? "bg-gradient-to-r from-violet-500 to-indigo-500" : "bg-gray-700"}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-300 ${form.ssoEnabled ? "translate-x-6" : "translate-x-1"}`} />
          </button>
        </div>
        {form.ssoEnabled && (
          <div><label className={lbl}>SSO Provider</label>
            <select className={cls} value={form.ssoProvider} onChange={(e) => set("ssoProvider", e.target.value)}>
              <option value="" className="bg-gray-900">Select</option>
              {["google", "microsoft", "okta"].map((p) => <option key={p} value={p} className="bg-gray-900 capitalize">{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
            </select>
          </div>
        )}
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-4">
          <div><p className="text-sm font-semibold text-white">API Access</p><p className="text-xs text-gray-400">External API enabled</p></div>
          <button type="button" onClick={() => set("apiAccessEnabled", !form.apiAccessEnabled)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ${form.apiAccessEnabled ? "bg-gradient-to-r from-violet-500 to-indigo-500" : "bg-gray-700"}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-300 ${form.apiAccessEnabled ? "translate-x-6" : "translate-x-1"}`} />
          </button>
        </div>
      </div>
      <div><label className={lbl}>Data Retention Period (days)</label><input type="number" className={cls} value={form.dataRetentionDays} onChange={(e) => set("dataRetentionDays", e.target.value)} /></div>
    </div>,

    /* 8 – Notes */
    <div key="s8" className="space-y-5">
      <div>
        <label className={lbl}>Onboarding Status</label>
        <select className={cls} value={form.onboardingStatus} onChange={(e) => set("onboardingStatus", e.target.value)}>
          {ONBOARDING_STATUSES.map((s) => <option key={s} value={s} className="bg-gray-900 capitalize">{s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</option>)}
        </select>
      </div>
      <div>
        <label className={lbl}>Internal Notes (Super Admin Only)</label>
        <textarea rows={5} className={cls + " resize-none"} value={form.internalNotes} onChange={(e) => set("internalNotes", e.target.value)} placeholder="Private notes visible only to super admin…" />
      </div>
    </div>,

    /* 9 – Team */
    <div key="s9" className="space-y-5">
      {teamMsg && <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">{teamMsg}</div>}
      {teamErr && <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2.5 text-sm text-red-400">{teamErr}</div>}

      {/* Add user button / form */}
      {!showAddUser ? (
        <button onClick={() => setShowAddUser(true)}
          className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"/></svg>
          Add Team Member
        </button>
      ) : (
        <div className="rounded-xl border border-white/10 bg-black/20 p-5 space-y-4">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">New Team Member</h3>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={lbl}>First Name</label><input className={cls} value={addForm.firstName} onChange={e => setAddForm(f => ({...f, firstName: e.target.value}))} placeholder="Jane" /></div>
            <div><label className={lbl}>Last Name</label><input className={cls} value={addForm.lastName} onChange={e => setAddForm(f => ({...f, lastName: e.target.value}))} placeholder="Doe" /></div>
            <div><label className={lbl}>Email *</label><input type="email" className={cls} value={addForm.email} onChange={e => setAddForm(f => ({...f, email: e.target.value}))} placeholder="jane@company.com" /></div>
            <div><label className={lbl}>Phone</label><input className={cls} value={addForm.phone} onChange={e => setAddForm(f => ({...f, phone: e.target.value}))} placeholder="+91 9876543210" /></div>
            <div><label className={lbl}>Password *</label><input type="password" className={cls} value={addForm.password} onChange={e => setAddForm(f => ({...f, password: e.target.value}))} placeholder="Min 8 characters" /></div>
            <div>
              <label className={lbl}>Role *</label>
              <select className={cls} value={addForm.roleName} onChange={e => setAddForm(f => ({...f, roleName: e.target.value}))}>
                {COMPANY_ROLES.map(r => <option key={r.value} value={r.value} className="bg-gray-900">{r.label}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-3 pt-1">
            <button onClick={handleAddUser} disabled={addSaving || !addForm.email || !addForm.password}
              className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40 transition">
              {addSaving ? "Creating…" : "Create User"}
            </button>
            <button onClick={() => { setShowAddUser(false); setTeamErr(""); }}
              className="rounded-xl border border-white/10 bg-white/5 px-5 py-2 text-sm font-medium text-gray-300 hover:bg-white/10 transition">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Team list */}
      {teamLoading ? (
        <div className="flex justify-center py-8"><div className="h-6 w-6 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" /></div>
      ) : teamUsers.length === 0 ? (
        <div className="rounded-xl border border-white/5 bg-white/[0.02] py-10 text-center text-sm text-gray-500">
          No team members yet. Add the first user above.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-white/10">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-left text-[10px] font-bold uppercase tracking-wider text-gray-400">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Roles</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {teamUsers.map((u: any) => (
                <tr key={u.id} className="hover:bg-white/[0.03] transition">
                  <td className="px-4 py-3 font-medium text-white">
                    {u.firstName || u.lastName ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() : "—"}
                  </td>
                  <td className="px-4 py-3 text-gray-400">{u.email}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.roles ?? []).map((r: string) => (
                        <span key={r} className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-300">{r}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.status === "active" ? "bg-emerald-500/20 text-emerald-400" : "bg-gray-500/20 text-gray-400"}`}>
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="px-4 py-3 text-right">
                    {u.status === "active" && (
                      <button onClick={() => handleDeactivate(u.id)}
                        className="rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-400 hover:bg-red-500/20 transition">
                        Deactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>,

    /* 10 – Streams */
    <div key="s10" className="space-y-6">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div>
          <p className="mt-1 text-xs text-gray-500">
            Enable the job streams this company hires for. AI scoring, question banks, and assessments will be scoped to the selected streams.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {form.preferredCategories.length > 0 ? (
            <span className="rounded-full bg-violet-500/20 px-3 py-1 text-xs font-bold text-violet-300 border border-violet-500/30">
              {form.preferredCategories.length} / {allCategories.length} enabled
            </span>
          ) : (
            <span className="rounded-full bg-gray-500/20 px-3 py-1 text-xs font-bold text-gray-400 border border-white/10">
              None enabled
            </span>
          )}
          {form.preferredCategories.length < allCategories.length && allCategories.length > 0 && (
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, preferredCategories: allCategories.map((c) => c.slug) }))}
              className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20"
            >
              Enable All
            </button>
          )}
          {form.preferredCategories.length > 0 && (
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, preferredCategories: [] }))}
              className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-400 transition hover:bg-red-500/20"
            >
              Disable All
            </button>
          )}
        </div>
      </div>

      {allCategories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-black/10 p-10 text-center">
          <p className="text-sm text-gray-500">No job streams configured yet.</p>
          <p className="mt-1 text-xs text-gray-600">Go to Platform → Job Categories to add streams.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {allCategories.map((cat) => {
            const active = form.preferredCategories.includes(cat.slug);
            return (
              <div
                key={cat.slug}
                onClick={() => toggleCategory(cat.slug)}
                className={`group relative cursor-pointer rounded-2xl border p-5 transition-all duration-200 ${
                  active
                    ? "border-violet-500/60 bg-gradient-to-br from-violet-500/10 to-indigo-500/5 shadow-[0_0_20px_rgba(139,92,246,0.15)]"
                    : "border-white/10 bg-white/3 hover:border-violet-500/30 hover:bg-white/5"
                }`}
              >
                {/* Toggle pill */}
                <div className="absolute right-4 top-4">
                  <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 ${active ? "bg-violet-500" : "bg-gray-700"}`}>
                    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${active ? "translate-x-4" : "translate-x-0.5"}`} />
                  </div>
                </div>

                {/* Icon + name */}
                <div className="mb-3 flex items-center gap-3">
                  {cat.icon ? (
                    <span className={`flex h-11 w-11 items-center justify-center rounded-xl text-2xl transition-all ${active ? "bg-violet-500/20" : "bg-white/5 group-hover:bg-white/10"}`}>
                      {cat.icon}
                    </span>
                  ) : (
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl text-xs font-bold text-gray-400 transition-all ${active ? "bg-violet-500/20 text-violet-300" : "bg-white/5"}`}>
                      {cat.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <p className={`text-sm font-bold transition-colors ${active ? "text-violet-300" : "text-gray-200"}`}>{cat.name}</p>
                    <p className="text-[10px] font-mono text-gray-600 mt-0.5">{cat.slug}</p>
                  </div>
                </div>

                {/* Status */}
                <div className={`mt-3 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${active ? "text-violet-400" : "text-gray-600"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-violet-400" : "bg-gray-600"}`} />
                  {active ? "Enabled for this company" : "Not enabled"}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-gray-600">
        Changes take effect after clicking <span className="text-gray-400 font-medium">Save Configuration</span> below.
      </p>
    </div>,
  ];

  return (
    <div className="animate-in fade-in duration-500">
      {/* Back */}
      <button onClick={() => router.push("/companies")} className="mb-6 flex items-center gap-2 text-sm font-semibold text-gray-400 transition-colors hover:text-violet-400">
        <span>←</span> Back to Companies
      </button>

      {/* Header */}
      <div className="mb-8">
        <h1 className="bg-gradient-to-r from-violet-400 to-indigo-400 bg-clip-text text-3xl font-bold tracking-tight text-transparent">
          {company.name || "New Company"}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {company.slug && <code className="rounded bg-black/40 px-2 py-1 text-xs text-gray-300 shadow-inner">{company.slug}</code>}
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shadow-sm border ${
            company.isActive ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" : "bg-red-500/10 text-red-400 border-red-500/20"
          }`}>
            <span className={`h-1 w-1 rounded-full ${company.isActive ? "bg-emerald-400" : "bg-red-400"}`} />
            {company.isActive ? "Active" : "Inactive"}
          </span>
          {form.onboardingStatus && (
            <span className="rounded-full border border-blue-500/20 bg-blue-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-300">
              {form.onboardingStatus.replace(/_/g, " ")}
            </span>
          )}
        </div>
      </div>

      {/* Progress bar / section nav */}
      <div className="mb-8 flex flex-wrap gap-1">
        {SECTION_NAMES.map((name, i) => (
          <button
            key={name}
            onClick={() => setActiveSection(i)}
            className={`rounded-lg px-3 py-2 text-xs font-bold uppercase tracking-wider transition-all duration-300 ${
              i === activeSection
                ? "bg-gradient-to-r from-violet-500 to-indigo-500 text-white shadow-[0_0_15px_rgba(139,92,246,0.3)]"
                : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-gray-200"
            }`}
          >
            <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[10px]">{i + 1}</span>
            {name}
          </button>
        ))}
      </div>

      {/* Alerts */}
      {error && <p className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-400 backdrop-blur-md">{error}</p>}
      {success && <p className="mb-6 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-400 backdrop-blur-md">{success}</p>}

      {/* Active section card */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-8 backdrop-blur-xl shadow-2xl">
        <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-violet-500/10 blur-[80px]" />
        <div className="relative z-10">
          <h2 className="mb-6 flex items-center gap-3 text-lg font-bold text-white">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-xs font-bold text-white">{activeSection + 1}</span>
            {SECTION_NAMES[activeSection]}
          </h2>
          {sections[activeSection]}
        </div>
      </div>

      {/* Nav + Save */}
      <div className="mt-8 flex items-center justify-between">
        <div className="flex gap-3">
          {activeSection > 0 && (
            <button onClick={() => setActiveSection(activeSection - 1)} className="rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-gray-300 transition-all hover:bg-white/10">
              ← Previous
            </button>
          )}
          {activeSection < sections.length - 1 && (
            <button onClick={() => setActiveSection(activeSection + 1)} className="rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-gray-300 transition-all hover:bg-white/10">
              Next →
            </button>
          )}
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-8 py-3 text-sm font-bold tracking-wide text-white transition-all hover:scale-[1.02] hover:shadow-[0_0_20px_rgba(139,92,246,0.4)] disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save Configuration"}
        </button>
      </div>
    </div>
  );
}
