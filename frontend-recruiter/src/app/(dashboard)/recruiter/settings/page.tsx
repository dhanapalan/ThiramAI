"use client";

import { useState, useEffect, useCallback } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Company {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  domain: string | null;
  industry: string | null;
  tagline: string | null;
  currency: string;
  preferredCategories: string[];
}

interface CompanyUser {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  status: string;
  roles: string[];
  created_at: string;
}

interface JobCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const INDUSTRIES = [
  "Technology", "Finance", "Healthcare", "Education", "Manufacturing",
  "Retail", "Logistics", "Media", "Legal", "Real Estate", "Hospitality",
  "Government", "Non-profit", "Other",
];

const CURRENCIES = [
  { code: "USD", label: "USD — US Dollar" },
  { code: "EUR", label: "EUR — Euro" },
  { code: "GBP", label: "GBP — British Pound" },
  { code: "INR", label: "INR — Indian Rupee" },
  { code: "AED", label: "AED — UAE Dirham" },
  { code: "SGD", label: "SGD — Singapore Dollar" },
  { code: "AUD", label: "AUD — Australian Dollar" },
  { code: "CAD", label: "CAD — Canadian Dollar" },
  { code: "JPY", label: "JPY — Japanese Yen" },
  { code: "MYR", label: "MYR — Malaysian Ringgit" },
];

const COMPANY_ROLES = [
  { value: "recruiter", label: "Recruiter" },
  { value: "hr", label: "HR" },
  { value: "manager", label: "Hiring Manager" },
  { value: "engineer", label: "Technical Interviewer" },
  { value: "cxo", label: "Executive (read-only)" },
];

type Tab = "company" | "team" | "preferences" | "email" | "ai";

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <RoleGuard permissions={["view_company"]}>
      <SettingsInner />
    </RoleGuard>
  );
}

function SettingsInner() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("company");
  const companyId = user?.companyId ?? "";

  if (!companyId) {
    return (
      <div className="p-8 text-gray-500">No company associated with your account.</div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="mb-6 text-2xl font-semibold text-gray-900">Settings</h1>

      {/* Tab bar */}
      <div className="mb-6 flex gap-1 border-b border-gray-200">
        {(["company", "team", "preferences", "email", "ai"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize transition-colors ${
              tab === t
                ? "border-b-2 border-blue-600 text-blue-700"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {t === "company" ? "Company" : 
             t === "team" ? "Team & Roles" : 
             t === "preferences" ? "Preferences" : 
             t === "email" ? "Email Settings" : 
             "AI Configuration"}
          </button>
        ))}
      </div>

      {tab === "company" && <CompanyTab companyId={companyId} />}
      {tab === "team" && <TeamTab companyId={companyId} />}
      {tab === "preferences" && <PreferencesTab companyId={companyId} />}
      {tab === "email" && <EmailTab companyId={companyId} />}
      {tab === "ai" && <AiTab companyId={companyId} />}
    </div>
  );
}

// ─── Company Tab ──────────────────────────────────────────────────────────────

function CompanyTab({ companyId }: { companyId: string }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [form, setForm] = useState({
    name: "", tagline: "", logoUrl: "", domain: "", industry: "",
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Keep a stable ref to reload user from /auth/me after save
  const reloadUser = useCallback(async () => {
    try {
      const fresh = await api.get<Company>(`/companies/${companyId}`);
      setCompany(fresh);
      setForm({
        name: fresh.name ?? "",
        tagline: fresh.tagline ?? "",
        logoUrl: fresh.logoUrl ?? "",
        domain: fresh.domain ?? "",
        industry: fresh.industry ?? "",
      });
    } catch { /* silent */ }
  }, [companyId]);

  useEffect(() => {
    reloadUser().catch(() => setErr("Failed to load company details."));
  }, [reloadUser]);

  const save = async () => {
    setErr(""); setMsg(""); setSaving(true);
    try {
      await api.patch(`/companies/${companyId}`, {
        name: form.name || undefined,
        tagline: form.tagline,
        logoUrl: form.logoUrl || null,
        domain: form.domain || null,
        industry: form.industry || null,
      });
      setMsg("Company details saved.");
      await reloadUser();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (!company) return <div className="py-8 text-center text-gray-400">Loading…</div>;

  return (
    <div className="space-y-5">
      {err && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{err}</p>}
      {msg && <p className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{msg}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Company Name *">
          <input
            className="input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Tagline">
          <input
            className="input"
            placeholder="e.g. Building the future of work"
            value={form.tagline}
            onChange={(e) => setForm({ ...form, tagline: e.target.value })}
          />
        </Field>
        <Field label="Logo URL">
          <input
            className="input"
            placeholder="https://…/logo.png"
            value={form.logoUrl}
            onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
          />
        </Field>
        <Field label="Domain">
          <input
            className="input"
            placeholder="acme.com"
            value={form.domain}
            onChange={(e) => setForm({ ...form, domain: e.target.value })}
          />
        </Field>
        <Field label="Industry">
          <select
            className="input"
            value={form.industry}
            onChange={(e) => setForm({ ...form, industry: e.target.value })}
          >
            <option value="">— Select —</option>
            {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </Field>
      </div>

      {form.logoUrl && (
        <div className="flex items-center gap-3">
          <img
            src={form.logoUrl}
            alt="Preview"
            className="h-12 w-12 rounded-lg border border-gray-200 object-contain p-0.5"
            onError={(e) => (e.currentTarget.style.display = "none")}
          />
          <span className="text-xs text-gray-400">Logo preview</span>
        </div>
      )}

      <button
        onClick={save}
        disabled={saving || !form.name}
        className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save Changes"}
      </button>
    </div>
  );
}

// ─── Team Tab ─────────────────────────────────────────────────────────────────

function TeamTab({ companyId }: { companyId: string }) {
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", password: "", phone: "", roleName: "recruiter" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadUsers = useCallback(() => {
    setLoading(true);
    api.get<{ users: CompanyUser[]; total: number }>("/users?limit=100")
      .then((d) => setUsers(d.users))
      .catch(() => setErr("Failed to load team."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  const createUser = async () => {
    if (!form.email.trim() || !form.password) return;
    setErr(""); setMsg(""); setSaving(true);
    try {
      await api.post("/users/create-direct", { ...form, companyId });
      setMsg(`User ${form.email} created successfully.`);
      setForm({ firstName: "", lastName: "", email: "", password: "", phone: "", roleName: "recruiter" });
      setShowForm(false);
      loadUsers();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Failed to create user.");
    } finally { setSaving(false); }
  };

  const deactivate = async (userId: string) => {
    if (!confirm("Deactivate this user?")) return;
    try {
      await api.delete(`/users/${userId}`);
      setUsers((u) => u.filter((x) => x.id !== userId));
    } catch {
      setErr("Failed to deactivate user.");
    }
  };

  return (
    <div className="space-y-6">
      {err && <p className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 ring-1 ring-red-200">{err}</p>}
      {msg && <p className="rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 ring-1 ring-emerald-200">{msg}</p>}

      {/* Add user */}
      {!showForm ? (
        <button onClick={() => setShowForm(true)}
          className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"/></svg>
          Add Team Member
        </button>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-5 space-y-4">
          <p className="text-sm font-semibold text-gray-800">New Team Member</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">First Name</label>
              <input className="input w-full" value={form.firstName} onChange={e => setForm(f => ({...f, firstName: e.target.value}))} placeholder="Jane" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">Last Name</label>
              <input className="input w-full" value={form.lastName} onChange={e => setForm(f => ({...f, lastName: e.target.value}))} placeholder="Doe" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">Email *</label>
              <input type="email" className="input w-full" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} placeholder="jane@company.com" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">Phone</label>
              <input className="input w-full" value={form.phone} onChange={e => setForm(f => ({...f, phone: e.target.value}))} placeholder="+91 9876543210" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">Password *</label>
              <input type="password" className="input w-full" value={form.password} onChange={e => setForm(f => ({...f, password: e.target.value}))} placeholder="Min 8 characters" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">Role *</label>
              <select className="input w-full" value={form.roleName} onChange={e => setForm(f => ({...f, roleName: e.target.value}))}>
                {COMPANY_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <button onClick={createUser} disabled={saving || !form.email || !form.password}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition">
              {saving ? "Creating…" : "Create User"}
            </button>
            <button onClick={() => { setShowForm(false); setErr(""); }}
              className="rounded-xl border border-gray-200 px-5 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 transition">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Users list */}
      {loading ? (
        <div className="py-6 text-center text-gray-400">Loading team…</div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-gray-200">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3 text-left">Name / Email</th>
                <th className="px-4 py-3 text-left">Roles</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Joined</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-gray-400">No team members yet.</td>
                </tr>
              )}
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">
                      {u.first_name || u.last_name
                        ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim()
                        : "—"}
                    </p>
                    <p className="text-xs text-gray-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.roles ?? []).map((r) => (
                        <span key={r} className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                          {r}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.status === "active"
                        ? "bg-green-50 text-green-700"
                        : "bg-gray-100 text-gray-500"
                    }`}>
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {new Date(u.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.status === "active" && (
                      <button
                        onClick={() => deactivate(u.id)}
                        className="text-xs text-red-500 hover:underline"
                      >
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
    </div>
  );
}

// ─── Preferences Tab ──────────────────────────────────────────────────────────

function PreferencesTab({ companyId }: { companyId: string }) {
  const [currency, setCurrency] = useState("USD");
  const [allCategories, setAllCategories] = useState<JobCategory[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([
      api.get<Company>(`/companies/${companyId}`),
      // Fetch job categories via public config endpoint
      fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api"}/config/job-categories`, {
        headers: { Authorization: `Bearer ${typeof window !== "undefined" ? localStorage.getItem("accessToken") : ""}` },
      }).then((r) => r.json()).catch(() => []),
    ]).then(([co, cats]) => {
      setCurrency(co.currency ?? "USD");
      const preferred = new Set<string>(co.preferredCategories ?? []);
      setSelected(preferred);
      setAllCategories(Array.isArray(cats) ? cats : []);
    }).catch(() => setErr("Failed to load preferences."))
      .finally(() => setLoading(false));
  }, [companyId]);

  const toggleCategory = (slug: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const save = async () => {
    setErr(""); setMsg(""); setSaving(true);
    try {
      await api.patch(`/companies/${companyId}`, {
        currency,
        preferredCategories: selected.size > 0 ? Array.from(selected) : [],
      });
      setMsg("Preferences saved. Job stream filter will apply immediately.");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="py-8 text-center text-gray-400">Loading…</div>;

  return (
    <div className="space-y-8">
      {err && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{err}</p>}
      {msg && <p className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{msg}</p>}

      {/* Currency */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-gray-700">Default Currency</h3>
        <p className="mb-2 text-xs text-gray-400">
          Used as the default currency when creating jobs and offers.
        </p>
        <select
          className="input w-64"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>{c.label}</option>
          ))}
        </select>
      </div>

      {/* Job Stream Types — read-only, managed by platform admin */}
      <div>
        <h3 className="mb-1 text-sm font-semibold text-gray-700">Job Stream Types</h3>
        <p className="mb-4 text-xs text-gray-400">
          These are the job categories configured by the platform administrator.
          Contact your admin to add or remove categories.
        </p>
        {allCategories.length === 0 ? (
          <p className="text-sm text-gray-400">No categories configured yet.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {allCategories.map((cat) => (
              <div
                key={cat.slug}
                className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-700"
              >
                <span className="text-xl leading-none">{cat.icon}</span>
                <span className="font-medium leading-tight">{cat.name}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-gray-400">
          {allCategories.length} {allCategories.length === 1 ? "category" : "categories"} available.
        </p>
      </div>

      <button
        onClick={save}
        disabled={saving}
        className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save Preferences"}
      </button>
    </div>
  );
}

// ─── Email Settings Tab ──────────────────────────────────────────────────────

function EmailTab({ companyId }: { companyId: string }) {
  const [form, setForm] = useState({
    host: "",
    port: "587",
    user: "",
    pass: "",
    from: "",
    secure: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get<any>(`/companies/${companyId}/settings`)
      .then((s) => {
        if (s?.smtp_settings) {
          setForm({
            host: s.smtp_settings.host || "",
            port: String(s.smtp_settings.port || "587"),
            user: s.smtp_settings.user || "",
            pass: s.smtp_settings.pass || "",
            from: s.smtp_settings.from || "",
            secure: !!s.smtp_settings.secure,
          });
        }
      })
      .catch(() => {
        // If settings don't exist yet, that's fine
      })
      .finally(() => setLoading(false));
  }, [companyId]);

  const save = async () => {
    setErr(""); setMsg(""); setSaving(true);
    try {
      await api.patch(`/companies/${companyId}/settings`, {
        smtp_settings: {
          ...form,
          port: parseInt(form.port, 10),
        },
      });
      setMsg("Email settings saved.");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="py-8 text-center text-gray-400">Loading…</div>;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-medium text-gray-900">Custom SMTP Configuration</h3>
        <p className="mt-1 text-sm text-gray-500">
          Configure your own SMTP server to send emails from your company domain. 
          If left empty, the system default will be used.
        </p>
      </div>

      {err && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{err}</p>}
      {msg && <p className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{msg}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="SMTP Host">
          <input
            className="input"
            placeholder="smtp.gmail.com"
            value={form.host}
            onChange={(e) => setForm({ ...form, host: e.target.value })}
          />
        </Field>
        <Field label="SMTP Port">
          <input
            className="input"
            type="number"
            placeholder="587"
            value={form.port}
            onChange={(e) => setForm({ ...form, port: e.target.value })}
          />
        </Field>
        <Field label="SMTP User">
          <input
            className="input"
            placeholder="user@example.com"
            value={form.user}
            onChange={(e) => setForm({ ...form, user: e.target.value })}
          />
        </Field>
        <Field label="SMTP Password">
          <input
            className="input"
            type="password"
            placeholder="••••••••"
            value={form.pass}
            onChange={(e) => setForm({ ...form, pass: e.target.value })}
          />
        </Field>
        <Field label="Sender Email (From)">
          <input
            className="input"
            placeholder="hr@yourcompany.com"
            value={form.from}
            onChange={(e) => setForm({ ...form, from: e.target.value })}
          />
        </Field>
        <div className="flex items-center gap-2 pt-6">
          <input
            type="checkbox"
            id="secure"
            checked={form.secure}
            onChange={(e) => setForm({ ...form, secure: e.target.checked })}
            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          />
          <label htmlFor="secure" className="text-sm text-gray-700">Use SSL/TLS (Port 465)</label>
        </div>
      </div>

      <div className="pt-4">
        <button
          onClick={save}
          disabled={saving}
          className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save Email Settings"}
        </button>
      </div>
    </div>
  );
}

// ─── AI Tab ─────────────────────────────────────────────────────────────────

const VOICE_AI_DEFAULTS = {
  maxQuestions: 7,
  mode: "questions" as "questions" | "duration",
  durationMins: 30,
  ttsProvider: "browser" as "browser" | "openai" | "vapi",
  passThreshold: 60,
  techWeight: 50,
  commWeight: 30,
  confWeight: 20,
};

function AiTab({ companyId }: { companyId: string }) {
  const [anthropicKey, setAnthropicKey] = useState("");
  const [vapiKey, setVapiKey] = useState("");
  const [voice, setVoice] = useState({ ...VOICE_AI_DEFAULTS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get<any>(`/companies/${companyId}/settings`)
      .then((s) => {
        if (s?.ai_settings?.anthropic_api_key) setAnthropicKey(s.ai_settings.anthropic_api_key);
        if (s?.ai_settings?.vapi_public_key) setVapiKey(s.ai_settings.vapi_public_key);
        if (s?.ai_settings?.voiceAi) {
          setVoice((prev) => ({ ...prev, ...s.ai_settings.voiceAi }));
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [companyId]);

  const save = async () => {
    const totalWeight = voice.techWeight + voice.commWeight + voice.confWeight;
    if (totalWeight !== 100) { setErr("Scoring weights must sum to 100%."); return; }
    setErr(""); setMsg(""); setSaving(true);
    try {
      await api.patch(`/companies/${companyId}/settings`, {
        ai_settings: {
          anthropic_api_key: anthropicKey.trim(),
          vapi_public_key: vapiKey.trim(),
          voiceAi: voice,
        },
      });
      setMsg("AI configuration saved.");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const setV = (k: keyof typeof VOICE_AI_DEFAULTS, v: any) =>
    setVoice((prev) => ({ ...prev, [k]: v }));

  const totalWeight = voice.techWeight + voice.commWeight + voice.confWeight;

  if (loading) return <div className="py-8 text-center text-gray-400">Loading…</div>;

  return (
    <div className="space-y-8">
      {err && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{err}</p>}
      {msg && <p className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{msg}</p>}

      {/* ── API Keys ── */}
      <section>
        <h3 className="text-base font-semibold text-gray-900">API Keys</h3>
        <p className="mt-1 text-xs text-gray-500">Keys for AI models used in candidate ranking, resume analysis, and interview question generation.</p>
        <div className="mt-4 max-w-md space-y-4">
          <Field label="Anthropic (Claude) API Key">
            <input className="input" type="password" placeholder="sk-ant-..."
              value={anthropicKey} onChange={(e) => setAnthropicKey(e.target.value)} />
            <p className="mt-1 text-[10px] text-gray-400">Used for voice AI questions, answer evaluation, and final report generation.</p>
          </Field>
          <Field label="Vapi Public Key">
            <input className="input" type="password" placeholder="your-vapi-public-key"
              value={vapiKey} onChange={(e) => setVapiKey(e.target.value)} />
            <p className="mt-1 text-[10px] text-gray-400">Enables real-time voice conversation mode. Get your key from <span className="text-indigo-500">vapi.ai</span>. When set, interviews use Vapi for voice instead of browser TTS.</p>
          </Field>
        </div>
      </section>

      <hr className="border-gray-200" />

      {/* ── Voice AI Interview ── */}
      <section>
        <h3 className="text-base font-semibold text-gray-900">Voice AI Interview</h3>
        <p className="mt-1 text-xs text-gray-500">
          Configure how AI-conducted voice interviews behave — question count, duration, scoring, and TTS voice.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">

          {/* Mode */}
          <div className="col-span-full">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Interview Mode</p>
            <div className="flex gap-3">
              {(["questions", "duration"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setV("mode", m)}
                  className={`rounded-lg border px-4 py-2 text-sm font-medium transition ${
                    voice.mode === m
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                  }`}>
                  {m === "questions" ? "📝 By Question Count" : "⏱ Time-Limited"}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] text-gray-400">
              {voice.mode === "questions"
                ? "Interview ends after the configured number of questions."
                : "Interview ends when the time limit is reached (candidate may not finish all questions)."}
            </p>
          </div>

          {/* Max Questions (shown always, as reference even in duration mode) */}
          <Field label={voice.mode === "questions" ? "Max Questions *" : "Target Questions"}>
            <div className="flex items-center gap-3">
              <input type="range" min={3} max={20} step={1}
                value={voice.maxQuestions}
                onChange={(e) => setV("maxQuestions", Number(e.target.value))}
                className="w-full accent-blue-600" />
              <span className="w-10 shrink-0 text-center text-sm font-bold text-gray-800">
                {voice.maxQuestions}
              </span>
            </div>
            <p className="text-[10px] text-gray-400">Range: 3 – 20 questions (default 7)</p>
          </Field>

          {/* Duration (shown when time-limited) */}
          <Field label="Interview Duration (minutes)">
            <select
              value={voice.durationMins}
              onChange={(e) => setV("durationMins", Number(e.target.value))}
              disabled={voice.mode === "questions"}
              className={`input ${voice.mode === "questions" ? "opacity-40 cursor-not-allowed" : ""}`}>
              {[10, 15, 20, 30, 45, 60, 90].map((d) => (
                <option key={d} value={d}>{d} minutes</option>
              ))}
            </select>
            <p className="text-[10px] text-gray-400">
              {voice.mode === "questions" ? "Enable time-limited mode to use this." : "Candidate has this long to complete the interview."}
            </p>
          </Field>

          {/* Pass Threshold */}
          <Field label="Pass Threshold (%)">
            <div className="flex items-center gap-3">
              <input type="range" min={40} max={90} step={5}
                value={voice.passThreshold}
                onChange={(e) => setV("passThreshold", Number(e.target.value))}
                className="w-full accent-blue-600" />
              <span className="w-10 shrink-0 text-center text-sm font-bold text-gray-800">
                {voice.passThreshold}%
              </span>
            </div>
            <p className="text-[10px] text-gray-400">Candidates scoring at or above this pass the AI interview stage.</p>
          </Field>

          {/* TTS Provider */}
          <Field label="Voice Mode">
            <select value={voice.ttsProvider} onChange={(e) => setV("ttsProvider", e.target.value as any)} className="input">
              <option value="browser">Browser Built-in TTS (free, text-based answers)</option>
              <option value="openai">OpenAI TTS (natural voice, requires OpenAI key)</option>
              <option value="vapi">Vapi Voice AI (full real-time voice call, requires Vapi key above)</option>
            </select>
            {voice.ttsProvider === "vapi" && !vapiKey && (
              <p className="mt-1 text-[10px] text-amber-600">⚠ Enter your Vapi Public Key above to enable this mode.</p>
            )}
          </Field>

          {/* Scoring Weights */}
          <div className="col-span-full">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              Scoring Weights
              <span className={`ml-2 text-xs font-bold ${totalWeight === 100 ? "text-green-600" : "text-red-600"}`}>
                ({totalWeight}% total — must be 100%)
              </span>
            </p>
            <div className="grid grid-cols-3 gap-4">
              {[
                { label: "Technical", key: "techWeight" as const },
                { label: "Communication", key: "commWeight" as const },
                { label: "Confidence", key: "confWeight" as const },
              ].map(({ label, key }) => (
                <div key={key}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-gray-600">{label}</span>
                    <span className="text-xs font-bold text-gray-800">{voice[key]}%</span>
                  </div>
                  <input type="range" min={0} max={100} step={5}
                    value={voice[key]}
                    onChange={(e) => setV(key, Number(e.target.value))}
                    className="w-full accent-blue-600" />
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] text-gray-400">How each dimension is weighted in the final AI interview score.</p>
          </div>
        </div>
      </section>

      <div className="pt-2">
        <button onClick={save} disabled={saving || totalWeight !== 100}
          className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {saving ? "Saving…" : "Save AI Settings"}
        </button>
      </div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-gray-600">{label}</label>
      {children}
    </div>
  );
}
