"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────
interface Company {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  industry: string | null;
  logo_url: string | null;
  tagline: string | null;
  description: string | null;
  full_description: string | null;
  streams: string[];
  stream_settings: Record<string, { focus: string; notes: string }>;
  subscription_status: string | null;
  subscription_plan: string | null;
  billing_email: string | null;
  billing_cycle: string | null;
  billing_address: string | null;
  subscription_starts_at: string | null;
  subscription_ends_at: string | null;
  trial_ends_at: string | null;
  total_user_seats: number | null;
  is_active: boolean;
  size: string | null;
  country: string | null;
  created_at: string;
}
interface Member {
  id: string; email: string; first_name: string; last_name: string;
  status: string; created_at: string; roles: string[];
}
interface Job {
  id: string; title: string; status: string;
  created_at: string; applicant_count: number;
}
interface CompanyDetail { company: Company; members: Member[]; jobs: Job[]; }
interface StreamOption  { slug: string; name: string; icon: string; }

// ─── Edit form state ──────────────────────────────────────────────────────────
interface EditForm {
  // General
  name: string; domain: string; industry: string; logo_url: string;
  size: string; country: string;
  // About
  tagline: string; description: string; full_description: string;
  // Streams
  streams: string[];
  stream_settings: Record<string, { focus: string; notes: string }>;
  // Billing
  status: string; plan: string;
  billing_email: string; billing_cycle: string; billing_address: string;
  subscription_starts_at: string; subscription_ends_at: string;
  trial_ends_at: string; total_user_seats: string;
}

type EditTab = "general" | "about" | "streams" | "stream-details" | "billing";

// ─── Constants ────────────────────────────────────────────────────────────────
const STATUS_BADGE: Record<string, string> = {
  active:    "bg-green-100 text-green-700",
  trial:     "bg-amber-100 text-amber-700",
  suspended: "bg-red-100 text-red-700",
  inactive:  "bg-gray-100 text-gray-500",
};

const EDIT_TABS: { id: EditTab; label: string }[] = [
  { id: "general",        label: "General"        },
  { id: "about",          label: "About"          },
  { id: "streams",        label: "Streams"        },
  { id: "stream-details", label: "Stream Details" },
  { id: "billing",        label: "Billing"        },
];

function toDateInput(iso: string | null) {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function fromForm(f: EditForm) {
  const c: Record<string, unknown> = {
    name:                  f.name.trim(),
    domain:                f.domain.trim() || null,
    industry:              f.industry.trim() || null,
    logo_url:              f.logo_url.trim() || null,
    size:                  f.size || null,
    country:               f.country.trim() || null,
    tagline:               f.tagline.trim() || null,
    description:           f.description.trim() || null,
    full_description:      f.full_description.trim() || null,
    streams:               f.streams,
    stream_settings:       f.stream_settings,
    status:                f.status || undefined,
    plan:                  f.plan || null,
    billing_email:         f.billing_email.trim() || null,
    billing_cycle:         f.billing_cycle || null,
    billing_address:       f.billing_address.trim() || null,
    total_user_seats:      f.total_user_seats ? parseInt(f.total_user_seats) : null,
    subscription_starts_at: f.subscription_starts_at || null,
    subscription_ends_at:   f.subscription_ends_at || null,
    trial_ends_at:          f.trial_ends_at || null,
  };
  return c;
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AdminCompanyDetailPage() {
  const { id }       = useParams<{ id: string }>();
  const searchParams = useSearchParams();

  const [detail,     setDetail]     = useState<CompanyDetail | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [streamOpts, setStreamOpts] = useState<StreamOption[]>([]);
  const [mode,       setMode]       = useState<"view" | "edit">(
    searchParams.get("mode") === "edit" ? "edit" : "view"
  );
  const [form,    setForm]    = useState<EditForm | null>(null);
  const [errors,  setErrors]  = useState<Partial<Record<keyof EditForm, string>>>({});
  const [saving,  setSaving]  = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [editTab, setEditTab] = useState<EditTab>("general");

  const load = useCallback(async () => {
    try {
      const d = await api.get<CompanyDetail>(`/admin/companies/${id}`);
      setDetail(d);
      setForm(buildForm(d.company));
    } catch {
      // not found handled in render
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    api.get<StreamOption[]>("/config/job-categories").then(setStreamOpts).catch(() => {});
  }, []);

  function buildForm(c: Company): EditForm {
    return {
      name: c.name ?? "",
      domain: c.domain ?? "",
      industry: c.industry ?? "",
      logo_url: c.logo_url ?? "",
      size: c.size ?? "",
      country: c.country ?? "",
      tagline: c.tagline ?? "",
      description: c.description ?? "",
      full_description: c.full_description ?? "",
      streams: c.streams ?? [],
      stream_settings: c.stream_settings ?? {},
      status: c.subscription_status ?? (c.is_active ? "active" : "inactive"),
      plan: c.subscription_plan ?? "",
      billing_email: c.billing_email ?? "",
      billing_cycle: c.billing_cycle ?? "",
      billing_address: c.billing_address ?? "",
      subscription_starts_at: toDateInput(c.subscription_starts_at),
      subscription_ends_at: toDateInput(c.subscription_ends_at),
      trial_ends_at: toDateInput(c.trial_ends_at),
      total_user_seats: c.total_user_seats?.toString() ?? "",
    };
  }

  function openEdit() {
    if (detail) setForm(buildForm(detail.company));
    setErrors({});
    setSaveErr("");
    setEditTab("general");
    setMode("edit");
  }

  function cancelEdit() {
    setMode("view");
    setErrors({});
    setSaveErr("");
  }

  function setF(patch: Partial<EditForm>) {
    setForm((f) => f ? { ...f, ...patch } : f);
  }

  function validate(): boolean {
    const e: Partial<Record<keyof EditForm, string>> = {};
    if (!form?.name.trim()) e.name = "Company name is required.";
    if (!form?.status)      e.status = "Status is required.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate() || !form) return;
    setSaving(true);
    setSaveErr("");
    try {
      await api.patch(`/admin/companies/${id}`, fromForm(form));
      await load();
      setMode("view");
    } catch {
      setSaveErr("Failed to save changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <RoleGuard roles={["admin"]}>
        <div className="flex h-40 items-center justify-center text-gray-400">Loading…</div>
      </RoleGuard>
    );
  }
  if (!detail) {
    return (
      <RoleGuard roles={["admin"]}>
        <div className="p-6 text-red-500">Company not found.</div>
      </RoleGuard>
    );
  }

  const { company: c, members, jobs } = detail;
  const effectiveStatus = c.subscription_status ?? (c.is_active ? "active" : "inactive");

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-6">

        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-gray-500">
          <Link href="/admin/companies" className="hover:text-indigo-600">Companies</Link>
          <span>/</span>
          <span className="text-gray-900 font-medium">{c.name}</span>
          {mode === "edit" && <><span>/</span><span className="font-medium text-indigo-600">Edit</span></>}
        </nav>

        {mode === "view" ? (
          <ViewMode c={c} effectiveStatus={effectiveStatus} members={members} jobs={jobs} streamOpts={streamOpts} onEdit={openEdit} />
        ) : (
          form && (
            <EditMode
              c={c}
              effectiveStatus={effectiveStatus}
              form={form}
              errors={errors}
              saving={saving}
              saveErr={saveErr}
              editTab={editTab}
              streamOpts={streamOpts}
              onTabChange={setEditTab}
              onChange={setF}
              onSave={handleSave}
              onCancel={cancelEdit}
            />
          )
        )}
      </div>
    </RoleGuard>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// VIEW MODE
// ═══════════════════════════════════════════════════════════════════════════════
function ViewMode({ c, effectiveStatus, members, jobs, streamOpts, onEdit }: {
  c: Company; effectiveStatus: string; members: Member[]; jobs: Job[];
  streamOpts: StreamOption[]; onEdit: () => void;
}) {
  const streamMap = Object.fromEntries(streamOpts.map((s) => [s.slug, `${s.icon} ${s.name}`]));

  return (
    <>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          {c.logo_url ? (
            <img src={c.logo_url} alt={c.name} className="h-12 w-12 rounded-xl border border-gray-200 object-contain" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white">
              {c.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{c.name}</h1>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_BADGE[effectiveStatus] ?? "bg-gray-100 text-gray-500"}`}>
                {effectiveStatus}
              </span>
            </div>
            {c.tagline && <p className="mt-0.5 text-sm text-gray-500">{c.tagline}</p>}
            <p className="mt-0.5 text-xs text-gray-400 font-mono">/{c.slug}{c.domain ? ` · ${c.domain}` : ""}</p>
          </div>
        </div>
        <button type="button" onClick={onEdit} className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          Edit Company
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Team Members", value: members.length },
          { label: "Jobs Posted",  value: jobs.length },
          { label: "Plan",         value: c.subscription_plan ? c.subscription_plan.charAt(0).toUpperCase() + c.subscription_plan.slice(1) : "—" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4 text-center shadow-sm">
            <p className="text-2xl font-bold text-indigo-700">{s.value}</p>
            <p className="text-xs text-gray-500 mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Details grid */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-gray-800">Company Details</h2>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 px-5 py-5 sm:grid-cols-3">
          <InfoRow label="ID"          value={<span className="font-mono text-xs">{c.id}</span>} />
          <InfoRow label="Slug"        value={<span className="font-mono text-xs">/{c.slug}</span>} />
          <InfoRow label="Domain"      value={c.domain ?? "—"} />
          <InfoRow label="Industry"    value={c.industry ?? "—"} />
          <InfoRow label="Size"        value={c.size ?? "—"} />
          <InfoRow label="Country"     value={c.country ?? "—"} />
          <InfoRow label="Created"     value={new Date(c.created_at).toLocaleString()} />
        </div>
        {c.description && (
          <div className="border-t border-gray-100 px-5 py-4">
            <p className="mb-1 text-xs font-medium text-gray-500">Short Description</p>
            <p className="text-sm text-gray-700">{c.description}</p>
          </div>
        )}
        {(c.streams ?? []).length > 0 && (
          <div className="border-t border-gray-100 px-5 py-4">
            <p className="mb-2 text-xs font-medium text-gray-500">Industry Streams</p>
            <div className="flex flex-wrap gap-2">
              {(c.streams ?? []).map((slug) => (
                <span key={slug} className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs text-indigo-700">
                  {streamMap[slug] ?? slug}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <MembersTable members={members} />
      <JobsTable jobs={jobs} />
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// EDIT MODE
// ═══════════════════════════════════════════════════════════════════════════════
function EditMode({ c, effectiveStatus, form, errors, saving, saveErr, editTab, streamOpts, onTabChange, onChange, onSave, onCancel }: {
  c: Company; effectiveStatus: string; form: EditForm;
  errors: Partial<Record<keyof EditForm, string>>;
  saving: boolean; saveErr: string; editTab: EditTab;
  streamOpts: StreamOption[];
  onTabChange: (t: EditTab) => void;
  onChange: (p: Partial<EditForm>) => void;
  onSave: () => void; onCancel: () => void;
}) {
  return (
    <>
      {/* ── Sticky edit header ──────────────────────────────────────────── */}
      <div className="sticky top-0 z-10 flex items-center justify-between rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          {c.logo_url ? (
            <img src={c.logo_url} alt={c.name} className="h-9 w-9 rounded-lg border border-gray-200 object-contain" />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              {c.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div>
            <h1 className="text-base font-semibold text-gray-900">{form.name || c.name}</h1>
            <span className={`text-xs font-medium capitalize ${STATUS_BADGE[effectiveStatus] ?? ""}`}>{effectiveStatus}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {saveErr && <p className="text-xs text-red-600">{saveErr}</p>}
          <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Cancel
          </button>
          <button type="button" onClick={onSave} disabled={saving} className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      {/* ── Tab bar ─────────────────────────────────────────────────────── */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-0" aria-label="Edit tabs">
          {EDIT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`px-5 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                editTab === t.id
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
              }`}
            >
              {t.label}
              {t.id === "stream-details" && form.streams.length > 0 && (
                <span className="ml-1.5 rounded-full bg-indigo-100 px-1.5 py-0.5 text-xs text-indigo-600">{form.streams.length}</span>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* ── Tab panels ──────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        {editTab === "general"        && <GeneralTab        form={form} errors={errors} onChange={onChange} c={c} />}
        {editTab === "about"          && <AboutTab          form={form} onChange={onChange} />}
        {editTab === "streams"        && <StreamsTab        form={form} onChange={onChange} streamOpts={streamOpts} />}
        {editTab === "stream-details" && <StreamDetailsTab  form={form} onChange={onChange} streamOpts={streamOpts} />}
        {editTab === "billing"        && <BillingTab        form={form} errors={errors} onChange={onChange} />}
      </div>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white px-5 py-4 shadow-sm">
        <button type="button" onClick={onSave} disabled={saving} className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          {saving ? "Saving…" : "Save Changes"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Cancel
        </button>
        {saveErr && <p className="text-sm text-red-600">{saveErr}</p>}
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: GENERAL
// ═══════════════════════════════════════════════════════════════════════════════
function GeneralTab({ form, errors, onChange, c }: {
  form: EditForm; errors: Partial<Record<keyof EditForm, string>>;
  onChange: (p: Partial<EditForm>) => void; c: Company;
}) {
  return (
    <div className="space-y-6 p-6">
      <SectionHeading title="Identity" sub="Core company information." />

      {/* Read-only strip */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-100 bg-gray-50 p-4 sm:grid-cols-3">
        <ReadField label="Company ID"  value={<span className="font-mono text-xs select-all">{c.id}</span>} />
        <ReadField label="Slug"        value={<span className="font-mono text-xs">/{c.slug}</span>} />
        <ReadField label="Created"     value={new Date(c.created_at).toLocaleDateString()} />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {/* Name */}
        <FormField htmlFor="f-name" label="Company Name" required error={errors.name}>
          <input
            id="f-name"
            value={form.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Acme Corp"
            className={inputCls(!!errors.name)}
          />
        </FormField>

        {/* Domain */}
        <FormField htmlFor="f-domain" label="Domain" hint="e.g. acme.com">
          <input
            id="f-domain"
            value={form.domain}
            onChange={(e) => onChange({ domain: e.target.value })}
            placeholder="acme.com"
            className={inputCls(false)}
          />
        </FormField>

        {/* Industry */}
        <FormField htmlFor="f-industry" label="Industry">
          <input
            id="f-industry"
            value={form.industry}
            onChange={(e) => onChange({ industry: e.target.value })}
            placeholder="e.g. Technology, Healthcare"
            className={inputCls(false)}
          />
        </FormField>

        {/* Size */}
        <FormField htmlFor="f-size" label="Company Size">
          <select id="f-size" aria-label="Company size" value={form.size} onChange={(e) => onChange({ size: e.target.value })} className={inputCls(false)}>
            <option value="">— Select size —</option>
            {["1-10","11-50","51-200","201-500","501-1000","1001-5000","5000+"].map((s) => (
              <option key={s} value={s}>{s} employees</option>
            ))}
          </select>
        </FormField>

        {/* Country */}
        <FormField htmlFor="f-country" label="Country">
          <input
            id="f-country"
            value={form.country}
            onChange={(e) => onChange({ country: e.target.value })}
            placeholder="e.g. India, United States"
            className={inputCls(false)}
          />
        </FormField>
      </div>

      <SectionHeading title="Logo" sub="Upload a file or paste a public URL." />
      <LogoUploader companyId={c.id} logoUrl={form.logo_url} onChange={(url) => onChange({ logo_url: url })} />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// LOGO UPLOADER
// ═══════════════════════════════════════════════════════════════════════════════
function LogoUploader({ companyId, logoUrl, onChange }: {
  companyId: string; logoUrl: string; onChange: (url: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr("");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("logo", file);
      const res = await api.upload<{ logo_url: string }>(`/admin/companies/${companyId}/logo`, fd);
      onChange(res.logo_url);
    } catch {
      setUploadErr("Upload failed. Max 2 MB, images only.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex items-start gap-5">
      {/* Preview box */}
      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 overflow-hidden">
        {logoUrl ? (
          <img src={logoUrl} alt="Logo preview" className="h-full w-full object-contain p-1"
            onError={(e) => { e.currentTarget.style.display = "none"; }} />
        ) : (
          <span className="text-2xl text-gray-300">🖼️</span>
        )}
      </div>

      <div className="flex-1 space-y-3">
        {/* File picker */}
        <div className="flex items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            id="logo-file"
            aria-label="Upload logo image"
            accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
            className="hidden"
            onChange={handleFile}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {uploading ? (
              <>
                <svg className="h-4 w-4 animate-spin text-indigo-500" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                </svg>
                Uploading…
              </>
            ) : (
              <>{logoUrl ? "Replace Logo" : "Upload Logo"}</>
            )}
          </button>
          {logoUrl && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="text-xs text-red-500 hover:text-red-700"
            >
              Remove
            </button>
          )}
          <span className="text-xs text-gray-400">PNG, JPG, SVG, WEBP · max 2 MB</span>
        </div>

        {uploadErr && <p className="text-xs text-red-600">{uploadErr}</p>}

        {/* URL fallback */}
        <FormField htmlFor="f-logo-url" label="Or paste a public URL">
          <input
            id="f-logo-url"
            value={logoUrl}
            onChange={(e) => onChange(e.target.value)}
            placeholder="https://example.com/logo.png"
            className={inputCls(false)}
          />
        </FormField>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: ABOUT
// ═══════════════════════════════════════════════════════════════════════════════
function AboutTab({ form, onChange }: { form: EditForm; onChange: (p: Partial<EditForm>) => void }) {
  return (
    <div className="space-y-6 p-6">
      <SectionHeading title="Company Profile" sub="Public-facing copy shown on career pages and job listings." />

      <FormField htmlFor="f-tagline" label="Tagline" hint="One-line pitch, max 100 characters">
        <input
          id="f-tagline"
          value={form.tagline}
          maxLength={100}
          onChange={(e) => onChange({ tagline: e.target.value })}
          placeholder="Hiring the best talent in Healthcare & Tech"
          className={inputCls(false)}
        />
        <p className="mt-1 text-right text-xs text-gray-400">{form.tagline.length}/100</p>
      </FormField>

      <FormField htmlFor="f-desc" label="Short Description" hint="Summary shown in search results, max 500 characters">
        <textarea
          id="f-desc"
          value={form.description}
          maxLength={500}
          rows={3}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Brief overview of the company, what they do and who they hire…"
          className={inputCls(false)}
        />
        <p className="mt-1 text-right text-xs text-gray-400">{form.description.length}/500</p>
      </FormField>

      <FormField htmlFor="f-fulldesc" label="Full Description" hint="Detailed company profile, shown on the company page">
        <textarea
          id="f-fulldesc"
          value={form.full_description}
          rows={8}
          onChange={(e) => onChange({ full_description: e.target.value })}
          placeholder="Write a full description: mission, culture, offices, notable achievements…"
          className={`${inputCls(false)} resize-y`}
        />
      </FormField>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: STREAMS
// ═══════════════════════════════════════════════════════════════════════════════
function StreamsTab({ form, onChange, streamOpts }: {
  form: EditForm; onChange: (p: Partial<EditForm>) => void; streamOpts: StreamOption[];
}) {
  function toggle(slug: string) {
    const next = form.streams.includes(slug)
      ? form.streams.filter((s) => s !== slug)
      : [...form.streams, slug];
    // Remove stream_settings for deselected streams
    const nextSettings = { ...form.stream_settings };
    if (!next.includes(slug)) delete nextSettings[slug];
    onChange({ streams: next, stream_settings: nextSettings });
  }

  return (
    <div className="p-6 space-y-5">
      <SectionHeading
        title="Industry Streams"
        sub="Select all industry verticals this company hires for. These determine the job categories shown to their recruiters."
      />

      {streamOpts.length === 0 ? (
        <p className="text-sm text-gray-400">No streams configured. Add them in Admin → Settings → Job Categories.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {streamOpts.map((s) => {
            const active = form.streams.includes(s.slug);
            return (
              <button
                key={s.slug}
                type="button"
                onClick={() => toggle(s.slug)}
                className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium transition-all ${
                  active
                    ? "border-indigo-500 bg-indigo-50 text-indigo-700 shadow-sm"
                    : "border-gray-200 bg-white text-gray-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                }`}
              >
                <span className="text-xl">{s.icon}</span>
                <span className="text-left leading-tight">{s.name}</span>
                {active && <span className="ml-auto text-indigo-500">✓</span>}
              </button>
            );
          })}
        </div>
      )}

      {form.streams.length > 0 && (
        <div className="rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-700">
          <strong>{form.streams.length}</strong> stream{form.streams.length !== 1 ? "s" : ""} selected.
          Go to the <strong>Stream Details</strong> tab to add per-stream specifics.
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: STREAM DETAILS (dynamic per stream)
// ═══════════════════════════════════════════════════════════════════════════════
function StreamDetailsTab({ form, onChange, streamOpts }: {
  form: EditForm; onChange: (p: Partial<EditForm>) => void; streamOpts: StreamOption[];
}) {
  if (form.streams.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-gray-400">
        <span className="text-3xl">🏷️</span>
        No streams selected. Go to the <strong className="text-gray-600">Streams</strong> tab first.
      </div>
    );
  }

  function patchStreamSetting(slug: string, key: "focus" | "notes", value: string) {
    const next = {
      ...form.stream_settings,
      [slug]: { ...(form.stream_settings[slug] ?? { focus: "", notes: "" }), [key]: value },
    };
    onChange({ stream_settings: next });
  }

  const streamMap = Object.fromEntries(streamOpts.map((s) => [s.slug, s]));

  return (
    <div className="divide-y divide-gray-100">
      {form.streams.map((slug) => {
        const opt = streamMap[slug];
        const settings = form.stream_settings[slug] ?? { focus: "", notes: "" };
        return (
          <div key={slug} className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{opt?.icon ?? "🏷️"}</span>
              <h3 className="text-base font-semibold text-gray-800">{opt?.name ?? slug}</h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Primary Focus / Specialization" hint="What this company hires for in this stream">
                <input
                  aria-label={`${opt?.name} primary focus`}
                  value={settings.focus}
                  onChange={(e) => patchStreamSetting(slug, "focus", e.target.value)}
                  placeholder={`e.g. ${slug === "healthcare" ? "ICU nursing, Oncology physicians" : "Full-stack engineers, DevOps"}`}
                  className={inputCls(false)}
                />
              </FormField>

              <FormField label="Notes" hint="Internal notes about this stream for the company">
                <textarea
                  aria-label={`${opt?.name} notes`}
                  value={settings.notes}
                  rows={2}
                  onChange={(e) => patchStreamSetting(slug, "notes", e.target.value)}
                  placeholder="Any internal notes about hiring in this stream…"
                  className={inputCls(false)}
                />
              </FormField>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB: BILLING
// ═══════════════════════════════════════════════════════════════════════════════
function BillingTab({ form, errors, onChange }: {
  form: EditForm; errors: Partial<Record<keyof EditForm, string>>;
  onChange: (p: Partial<EditForm>) => void;
}) {
  return (
    <div className="space-y-6 p-6">
      <SectionHeading title="Subscription" sub="Plan, status, and key subscription dates." />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {/* Status */}
        <FormField htmlFor="f-status" label="Account Status" required error={errors.status}>
          <select
            id="f-status"
            aria-label="Account status"
            value={form.status}
            onChange={(e) => onChange({ status: e.target.value })}
            className={inputCls(!!errors.status)}
          >
            <option value="">— Select —</option>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="suspended">Suspended</option>
            <option value="inactive">Inactive</option>
          </select>
          <p className="mt-1 text-xs text-gray-400">Suspended / Inactive companies cannot log in.</p>
        </FormField>

        {/* Plan */}
        <FormField htmlFor="f-plan" label="Subscription Plan">
          <select id="f-plan" aria-label="Subscription plan" value={form.plan} onChange={(e) => onChange({ plan: e.target.value })} className={inputCls(false)}>
            <option value="">— No plan —</option>
            <option value="starter">Starter</option>
            <option value="growth">Growth</option>
            <option value="enterprise">Enterprise</option>
          </select>
        </FormField>

        {/* Billing Cycle */}
        <FormField htmlFor="f-cycle" label="Billing Cycle">
          <select id="f-cycle" aria-label="Billing cycle" value={form.billing_cycle} onChange={(e) => onChange({ billing_cycle: e.target.value })} className={inputCls(false)}>
            <option value="">— None —</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="annual">Annual</option>
          </select>
        </FormField>

        {/* Subscription start */}
        <FormField htmlFor="f-sub-start" label="Subscription Starts">
          <input
            id="f-sub-start"
            type="date"
            aria-label="Subscription start date"
            value={form.subscription_starts_at}
            onChange={(e) => onChange({ subscription_starts_at: e.target.value })}
            className={inputCls(false)}
          />
        </FormField>

        {/* Subscription end */}
        <FormField htmlFor="f-sub-end" label="Subscription Ends">
          <input
            id="f-sub-end"
            type="date"
            aria-label="Subscription end date"
            value={form.subscription_ends_at}
            onChange={(e) => onChange({ subscription_ends_at: e.target.value })}
            className={inputCls(false)}
          />
        </FormField>

        {/* Trial end */}
        <FormField htmlFor="f-trial" label="Trial Ends">
          <input
            id="f-trial"
            type="date"
            aria-label="Trial end date"
            value={form.trial_ends_at}
            onChange={(e) => onChange({ trial_ends_at: e.target.value })}
            className={inputCls(false)}
          />
        </FormField>

        {/* Total seats */}
        <FormField htmlFor="f-seats" label="User Seats" hint="Maximum users allowed">
          <input
            id="f-seats"
            type="number"
            min={1}
            value={form.total_user_seats}
            onChange={(e) => onChange({ total_user_seats: e.target.value })}
            placeholder="50"
            className={inputCls(false)}
          />
        </FormField>
      </div>

      <SectionHeading title="Billing Contact" sub="Contact details used for invoices and payment communication." />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <FormField htmlFor="f-bemail" label="Billing Email">
          <input
            id="f-bemail"
            type="email"
            value={form.billing_email}
            onChange={(e) => onChange({ billing_email: e.target.value })}
            placeholder="billing@acme.com"
            className={inputCls(false)}
          />
        </FormField>

        <FormField htmlFor="f-baddr" label="Billing Address">
          <textarea
            id="f-baddr"
            rows={3}
            value={form.billing_address}
            onChange={(e) => onChange({ billing_address: e.target.value })}
            placeholder="123 Main St, City, Country"
            className={inputCls(false)}
          />
        </FormField>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SHARED COMPONENTS (View mode)
// ═══════════════════════════════════════════════════════════════════════════════
function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      <p className="text-sm text-gray-800">{value}</p>
    </div>
  );
}

function MembersTable({ members }: { members: Member[] }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-gray-800">Team Members ({members.length})</h2>
      </div>
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left">
          <tr>
            {["Name", "Email", "Roles", "Status", "Joined"].map((h) => (
              <th key={h} className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {members.length === 0 ? (
            <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-gray-400">No members yet</td></tr>
          ) : members.map((m) => (
            <tr key={m.id} className="hover:bg-gray-50">
              <td className="px-4 py-3 font-medium text-gray-800">{m.first_name} {m.last_name}</td>
              <td className="px-4 py-3 text-gray-500">{m.email}</td>
              <td className="px-4 py-3">
                {(m.roles ?? []).filter(Boolean).map((r) => (
                  <span key={r} className="mr-1 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-700">{r}</span>
                ))}
              </td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.status === "active" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>
                  {m.status}
                </span>
              </td>
              <td className="px-4 py-3 text-gray-500 text-xs">{new Date(m.created_at).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function JobsTable({ jobs }: { jobs: Job[] }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-gray-800">Jobs ({jobs.length})</h2>
      </div>
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left">
          <tr>
            {["Title", "Status", "Applicants", "Posted"].map((h) => (
              <th key={h} className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {jobs.length === 0 ? (
            <tr><td colSpan={4} className="px-4 py-6 text-center text-sm text-gray-400">No jobs posted</td></tr>
          ) : jobs.map((j) => (
            <tr key={j.id} className="hover:bg-gray-50">
              <td className="px-4 py-3 font-medium text-gray-800">{j.title}</td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${j.status === "open" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>
                  {j.status}
                </span>
              </td>
              <td className="px-4 py-3 text-center">{j.applicant_count}</td>
              <td className="px-4 py-3 text-gray-500 text-xs">{new Date(j.created_at).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// FORM HELPERS
// ═══════════════════════════════════════════════════════════════════════════════
function SectionHeading({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="border-b border-gray-100 pb-3">
      <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
      {sub && <p className="mt-0.5 text-xs text-gray-400">{sub}</p>}
    </div>
  );
}

function FormField({ htmlFor, label, required, hint, error, children }: {
  htmlFor?: string; label: string; required?: boolean; hint?: string; error?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center gap-1 text-sm font-medium text-gray-700">
        {label}
        {required && <span className="text-red-500" aria-hidden="true">*</span>}
        {hint && !required && <span className="text-xs font-normal text-gray-400">— {hint}</span>}
      </label>
      {children}
      {error && <p className="mt-1 flex items-center gap-1 text-xs text-red-600"><span aria-hidden="true">⚠</span> {error}</p>}
    </div>
  );
}

function ReadField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-gray-500">{label}</p>
      <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600">{value}</div>
    </div>
  );
}

function inputCls(hasError: boolean) {
  return `w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 ${
    hasError
      ? "border-red-400 bg-red-50 focus:ring-red-300"
      : "border-gray-300 focus:border-indigo-500 focus:ring-indigo-200"
  }`;
}
