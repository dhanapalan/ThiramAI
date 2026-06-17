"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────
interface Setting {
  key: string;
  value: string | null;
  category: string;
  is_secret: boolean;
  description: string;
  updated_at: string;
}

interface JobCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  prompts: string[];
  is_active: boolean;
  sort_order: number;
}

type Category = "email" | "billing" | "oauth" | "bgv" | "job-categories";

const CATEGORY_LABELS: Record<Category, string> = {
  email:           "Email / SMTP",
  billing:         "Stripe / Billing",
  oauth:           "OAuth Providers",
  bgv:             "Background Verification",
  "job-categories": "Job Categories",
};

const TABS: Category[] = ["email", "billing", "oauth", "bgv", "job-categories"];

// ─── Field label overrides ────────────────────────────────────────────────────
const FIELD_LABELS: Record<string, string> = {
  smtp_host:             "SMTP Host",
  smtp_port:             "SMTP Port",
  smtp_user:             "SMTP Username",
  smtp_pass:             "SMTP Password",
  email_from:            "From Address",
  recruiter_app_url:     "Recruiter Portal URL",
  candidate_app_url:     "Candidate Portal URL",
  stripe_publishable_key:"Stripe Publishable Key",
  stripe_secret_key:     "Stripe Secret Key",
  stripe_webhook_secret: "Stripe Webhook Secret",
  google_client_id:      "Google Client ID",
  google_client_secret:  "Google Client Secret",
  linkedin_client_id:    "LinkedIn Client ID",
  linkedin_client_secret:"LinkedIn Client Secret",
  bgv_vendor_url:        "BGV Vendor API URL",
  bgv_vendor_api_key:    "BGV Vendor API Key",
  bgv_webhook_secret:    "BGV Webhook Secret",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function displayValue(s: Setting): string {
  if (s.value === null || s.value === "") return "";
  return s.value; // secrets already masked to "••••••••" by API
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function PlatformSettingsPage() {
  const [settings, setSettings]     = useState<Setting[]>([]);
  const [activeTab, setActiveTab]   = useState<Category>("email");
  const [draft, setDraft]           = useState<Record<string, string>>({});
  const [loading, setLoading]       = useState(true);
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState("");
  const [success, setSuccess]       = useState("");
  // Test email
  const [testTo,  setTestTo]        = useState("");
  const [testing, setTesting]       = useState(false);
  const [testMsg, setTestMsg]       = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.get<Setting[]>("/admin/settings");
      setSettings(data);
      // Initialise draft from current values (secrets show as mask string — leave editable)
      const init: Record<string, string> = {};
      for (const s of data) init[s.key] = displayValue(s);
      setDraft(init);
    } catch {
      setError("Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const tabSettings = settings.filter((s) => s.category === activeTab);

  function onChange(key: string, val: string) {
    setDraft((d) => ({ ...d, [key]: val }));
    setSuccess("");
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      // Only send keys in the current tab
      const payload: Record<string, string> = {};
      for (const s of tabSettings) payload[s.key] = draft[s.key] ?? "";
      const res = await api.put<{ updated: number }>("/admin/settings", { settings: payload });
      setSuccess(`${res.updated} setting${res.updated !== 1 ? "s" : ""} saved.`);
      await load(); // refresh to get updated_at
    } catch {
      setError("Failed to save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestEmail() {
    if (!testTo) return;
    setTesting(true);
    setTestMsg("");
    try {
      const res = await api.post<{ message: string }>("/admin/settings/test-email", { to: testTo });
      setTestMsg(res.message);
    } catch (e: unknown) {
      setTestMsg("Failed: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <RoleGuard roles={["admin"]}>
        <div className="flex h-40 items-center justify-center text-gray-400">Loading…</div>
      </RoleGuard>
    );
  }

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Platform Settings</h1>
          <p className="text-sm text-gray-500 mt-1">
            Configure SMTP, Stripe, OAuth, and BGV integrations. Changes take effect immediately — no restart required.
          </p>
        </div>

        {/* Tabs */}
        <div className="border-b border-gray-200">
          <nav className="flex gap-1" aria-label="Settings tabs">
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => { setActiveTab(tab); setSuccess(""); setError(""); }}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === tab
                    ? "border-indigo-600 text-indigo-600"
                    : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                }`}
              >
                {CATEGORY_LABELS[tab]}
              </button>
            ))}
          </nav>
        </div>

        {/* Job Categories tab has its own panel */}
        {activeTab === "job-categories" ? (
          <JobCategoriesPanel />
        ) : (
          /* Generic settings form */
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="p-6 space-y-5">
              {tabSettings.length === 0 && (
                <p className="text-sm text-gray-400">No settings in this category.</p>
              )}

              {tabSettings.map((s) => (
                <div key={s.key}>
                  <label
                    htmlFor={`setting-${s.key}`}
                    className="block text-sm font-medium text-gray-700 mb-1"
                  >
                    {FIELD_LABELS[s.key] ?? s.key}
                    {s.is_secret && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                        Secret
                      </span>
                    )}
                  </label>
                  {s.description && (
                    <p className="text-xs text-gray-400 mb-1">{s.description}</p>
                  )}
                  <input
                    id={`setting-${s.key}`}
                    type={s.is_secret ? "password" : "text"}
                    placeholder={s.is_secret ? "Enter new value to update (leave blank to keep current)" : ""}
                    value={draft[s.key] ?? ""}
                    onChange={(e) => onChange(s.key, e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  {s.updated_at && (
                    <p className="mt-0.5 text-xs text-gray-400">
                      Last updated: {new Date(s.updated_at).toLocaleString()}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-4 border-t border-gray-100 px-6 py-4">
              <div className="flex-1">
                {error   && <p className="text-sm text-red-600">{error}</p>}
                {success && <p className="text-sm text-green-600">{success}</p>}
              </div>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </div>
        )}

        {/* Test Email — only visible on Email tab */}
        {activeTab === "email" && (
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Send Test Email</h2>
            <p className="text-xs text-gray-500 mb-3">
              Verify that your SMTP settings are correct by sending a test email. Save settings first.
            </p>
            <div className="flex gap-3">
              <input
                id="test-email-to"
                type="email"
                placeholder="recipient@example.com"
                value={testTo}
                onChange={(e) => { setTestTo(e.target.value); setTestMsg(""); }}
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={handleTestEmail}
                disabled={testing || !testTo}
                className="rounded-lg bg-gray-800 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
              >
                {testing ? "Sending…" : "Send Test"}
              </button>
            </div>
            {testMsg && (
              <p className={`mt-2 text-sm ${testMsg.startsWith("Failed") ? "text-red-600" : "text-green-600"}`}>
                {testMsg}
              </p>
            )}
          </div>
        )}

        {/* Quick help cards */}
        {activeTab === "email" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <strong>Free SMTP options:</strong> Gmail (smtp.gmail.com:587 with App Password),
            Mailgun (smtp.mailgun.org:587), Brevo (smtp-relay.brevo.com:587),
            or Mailtrap (for testing). If no SMTP is configured, OTPs and invitation links are printed to API logs.
          </div>
        )}

        {activeTab === "billing" && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
            <strong>Stripe setup:</strong> Get your keys from{" "}
            <span className="font-mono">dashboard.stripe.com → Developers → API keys</span>.
            For the webhook secret, run:{" "}
            <span className="font-mono">stripe listen --forward-to localhost:4000/api/billing/webhook</span>{" "}
            and copy the displayed secret.
          </div>
        )}

        {activeTab === "oauth" && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
            <strong>Google OAuth:</strong> Create credentials at{" "}
            <span className="font-mono">console.cloud.google.com → APIs → Credentials</span>.
            {" "}<strong>LinkedIn OAuth:</strong> Create an app at{" "}
            <span className="font-mono">developer.linkedin.com</span>.
          </div>
        )}

        {activeTab === "bgv" && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
            <strong>BGV vendor:</strong> Supports Checkr, HireRight, or any REST-based BGV provider.
            Enter the vendor's API base URL and your API key from their dashboard.
          </div>
        )}
      </div>
    </RoleGuard>
  );
}

// ─── Job Categories Panel ─────────────────────────────────────────────────────

const EMPTY_CAT: Omit<JobCategory, "id"> = {
  name: "", slug: "", icon: "💼", prompts: [], is_active: true, sort_order: 0,
};

function JobCategoriesPanel() {
  const [cats, setCats]         = useState<JobCategory[]>([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [editing, setEditing]   = useState<JobCategory | null>(null);
  const [adding, setAdding]     = useState(false);
  const [draft, setDraft]       = useState<Omit<JobCategory, "id">>(EMPTY_CAT);
  const [saving, setSaving]     = useState(false);
  const [promptInput, setPromptInput] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<JobCategory[]>("/admin/job-categories");
      setCats(data);
    } catch {
      setError("Failed to load job categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function openAdd() {
    setDraft({ ...EMPTY_CAT });
    setPromptInput("");
    setAdding(true);
    setEditing(null);
  }

  function openEdit(cat: JobCategory) {
    setDraft({ name: cat.name, slug: cat.slug, icon: cat.icon, prompts: [...cat.prompts], is_active: cat.is_active, sort_order: cat.sort_order });
    setPromptInput("");
    setEditing(cat);
    setAdding(false);
  }

  function cancelForm() { setAdding(false); setEditing(null); }

  function addPrompt() {
    const p = promptInput.trim();
    if (!p || draft.prompts.includes(p)) return;
    setDraft((d) => ({ ...d, prompts: [...d.prompts, p] }));
    setPromptInput("");
  }

  function removePrompt(idx: number) {
    setDraft((d) => ({ ...d, prompts: d.prompts.filter((_, i) => i !== idx) }));
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      if (editing) {
        await api.put(`/admin/job-categories/${editing.id}`, draft);
      } else {
        await api.post("/admin/job-categories", draft);
      }
      await load();
      cancelForm();
    } catch {
      setError("Failed to save category.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this category? This cannot be undone.")) return;
    try {
      await api.delete(`/admin/job-categories/${id}`);
      await load();
    } catch {
      setError("Failed to delete category.");
    }
  }

  async function toggleActive(cat: JobCategory) {
    try {
      await api.put(`/admin/job-categories/${cat.id}`, { ...cat, is_active: !cat.is_active });
      await load();
    } catch {
      setError("Failed to update category.");
    }
  }

  if (loading) return <div className="py-10 text-center text-sm text-gray-400">Loading…</div>;

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-red-600">{error}</p>}

      {/* Add/Edit form */}
      {(adding || editing) && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-indigo-800">
            {editing ? `Edit: ${editing.name}` : "New Category"}
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="cat-name" className="mb-1 block text-xs font-medium text-gray-700">Name</label>
              <input
                id="cat-name"
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="e.g. Healthcare"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cat-slug" className="mb-1 block text-xs font-medium text-gray-700">Slug</label>
              <input
                id="cat-slug"
                value={draft.slug}
                onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value }))}
                placeholder="e.g. healthcare"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cat-icon" className="mb-1 block text-xs font-medium text-gray-700">Icon (emoji)</label>
              <input
                id="cat-icon"
                value={draft.icon}
                onChange={(e) => setDraft((d) => ({ ...d, icon: e.target.value }))}
                placeholder="💼"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-700">Example Prompts</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {draft.prompts.map((p, i) => (
                <span key={i} className="flex items-center gap-1 rounded-full border border-indigo-300 bg-white px-3 py-1 text-xs">
                  {p}
                  <button type="button" onClick={() => removePrompt(i)} className="ml-1 text-gray-400 hover:text-red-500" aria-label={`Remove prompt ${i + 1}`}>×</button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addPrompt())}
                placeholder="Type a prompt and press Enter or Add"
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                aria-label="New prompt text"
              />
              <button type="button" onClick={addPrompt} className="rounded-lg border border-indigo-400 px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-100">Add</button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="cat-sort" className="text-xs font-medium text-gray-700">Sort order</label>
              <input
                id="cat-sort"
                type="number"
                value={draft.sort_order}
                onChange={(e) => setDraft((d) => ({ ...d, sort_order: Number(e.target.value) }))}
                className="w-20 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
              <input
                type="checkbox"
                checked={draft.is_active}
                onChange={(e) => setDraft((d) => ({ ...d, is_active: e.target.checked }))}
                className="rounded"
              />
              Active (visible to recruiters)
            </label>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button type="button" onClick={handleSave} disabled={saving || !draft.name.trim() || !draft.slug.trim()} className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
              {saving ? "Saving…" : editing ? "Update" : "Create"}
            </button>
            <button type="button" onClick={cancelForm} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          </div>
        </div>
      )}

      {/* Category list */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-gray-800">Job Categories</h2>
            <p className="mt-0.5 text-xs text-gray-500">These categories and prompts appear on the recruiter's Create Job (AI) page.</p>
          </div>
          {!adding && !editing && (
            <button type="button" onClick={openAdd} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              + Add Category
            </button>
          )}
        </div>

        {cats.length === 0 ? (
          <p className="px-5 py-6 text-sm text-gray-400">No categories yet. Add one above.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {cats.map((cat) => (
              <li key={cat.id} className="flex items-start gap-4 px-5 py-4">
                <span className="mt-0.5 text-2xl">{cat.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900">{cat.name}</span>
                    <span className="text-xs text-gray-400 font-mono">{cat.slug}</span>
                    {!cat.is_active && (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">Hidden</span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {cat.prompts.slice(0, 5).map((p, i) => (
                      <span key={i} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{p}</span>
                    ))}
                    {cat.prompts.length > 5 && (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-400">+{cat.prompts.length - 5} more</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={() => toggleActive(cat)} className={`rounded px-2.5 py-1 text-xs font-medium ${cat.is_active ? "bg-green-100 text-green-700 hover:bg-green-200" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                    {cat.is_active ? "Active" : "Inactive"}
                  </button>
                  <button type="button" onClick={() => openEdit(cat)} className="rounded px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100">Edit</button>
                  <button type="button" onClick={() => handleDelete(cat.id)} className="rounded px-2.5 py-1 text-xs font-medium text-red-500 hover:bg-red-50">Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
