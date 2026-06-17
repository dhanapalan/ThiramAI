"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface Company {
  id: string;
  name: string;
  slug: string;
  domain?: string;
  industry?: string;
  logoUrl?: string;
  isActive: boolean;
  userCount: number;
  createdAt: string;
  subscriptionPlan?: string | null;
  subscriptionStatus?: string | null;
  trialEndsAt?: string | null;
}

export default function CompaniesPage() {
  const router = useRouter();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ name: "", slug: "", domain: "", industry: "" });
  const [formError, setFormError] = useState("");

  const load = () => {
    setLoading(true);
    api
      .get<Company[]>("/companies")
      .then((data) => setCompanies(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleCreate = async () => {
    setFormError("");
    if (!formData.name.trim() || !formData.slug.trim()) {
      setFormError("Name and slug are required");
      return;
    }
    if (!/^[a-z0-9-]+$/.test(formData.slug)) {
      setFormError("Slug must be lowercase letters, numbers, and hyphens only");
      return;
    }
    try {
      const created = await api.post<{ id: string }>("/companies", formData);
      setShowForm(false);
      setFormData({ name: "", slug: "", domain: "", industry: "" });
      if (created?.id) {
        router.push(`/companies/${created.id}`);
      } else {
        load();
      }
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to create company");
    }
  };

  const toggleActive = async (id: string, current: boolean) => {
    await api.patch(`/companies/${id}`, { isActive: !current });
    load();
  };

  const inputCls = "w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white placeholder-gray-500 shadow-inner backdrop-blur-sm transition-all focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500";

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Companies</h1>
          <p className="text-sm text-gray-500">Manage tenant organizations</p>
        </div>
        <button
          onClick={() => { setShowForm(!showForm); setFormError(""); }}
          className="rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 py-2.5 text-sm font-bold text-white transition-all hover:scale-[1.02] hover:shadow-[0_0_20px_rgba(139,92,246,0.4)]"
        >
          {showForm ? "Cancel" : "+ Onboard Company"}
        </button>
      </div>

      {showForm && (
        <div className="mb-6 relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl shadow-2xl">
          <div className="absolute -right-16 -top-16 h-32 w-32 rounded-full bg-violet-500/10 blur-[60px]" />
          <div className="relative z-10">
            <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-white">Quick Onboard – Basic Details</h2>
            <p className="mb-5 text-xs text-gray-400">Fill the essentials now. After creation, double-click the row to complete the full onboarding form.</p>
            {formError && (
              <p className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-400 backdrop-blur-md">{formError}</p>
            )}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-gray-400">Company Name *</label>
                <input className={inputCls} value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="Company name" />
              </div>
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-gray-400">Slug *</label>
                <input className={inputCls} value={formData.slug} onChange={(e) => setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} placeholder="company-slug" />
              </div>
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-gray-400">Domain</label>
                <input className={inputCls} value={formData.domain} onChange={(e) => setFormData({ ...formData, domain: e.target.value })} placeholder="example.com" />
              </div>
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-gray-400">Industry</label>
                <input className={inputCls} value={formData.industry} onChange={(e) => setFormData({ ...formData, industry: e.target.value })} placeholder="Technology" />
              </div>
            </div>
            <button
              onClick={handleCreate}
              className="mt-6 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-6 py-3 text-sm font-bold tracking-wide text-white transition-all hover:scale-[1.02] hover:shadow-[0_0_20px_rgba(139,92,246,0.4)]"
            >
              Create &amp; Open Full Onboarding →
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-500 border-t-transparent" />
        </div>
      ) : companies.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-12 text-center backdrop-blur-xl">
          <p className="text-gray-400 text-lg">No companies onboarded yet.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/10 bg-black/20">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Name</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Slug</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Industry</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Subscription</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Users</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Status</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Created</th>
                <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {companies.map((c) => (
                <tr
                  key={c.id}
                  className="group transition-colors hover:bg-white/[0.03] cursor-pointer"
                  onDoubleClick={() => router.push(`/companies/${c.id}`)}
                >
                  <td className="px-6 py-4 font-semibold text-white">
                    <Link href={`/companies/${c.id}`} className="transition-colors group-hover:text-violet-400">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-6 py-4">
                    <code className="rounded bg-black/40 px-2 py-1 font-mono text-xs text-gray-400 shadow-inner group-hover:text-gray-300">
                      {c.slug}
                    </code>
                  </td>
                  <td className="px-6 py-4 text-gray-400 group-hover:text-gray-300">{c.industry || "—"}</td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-medium capitalize text-gray-200">
                        {c.subscriptionPlan || "Unassigned"}
                      </span>
                      <span className="text-xs uppercase tracking-wider text-gray-500">
                        {c.subscriptionStatus || "No billing status"}
                      </span>
                      {c.trialEndsAt && (
                        <span className="text-xs text-amber-400">
                          Trial ends {new Date(c.trialEndsAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-gray-400 font-medium">{c.userCount}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider shadow-sm border ${
                        c.isActive
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-[0_0_10px_rgba(16,185,129,0.1)]"
                          : "bg-red-500/10 text-red-400 border-red-500/20 shadow-[0_0_10px_rgba(239,68,68,0.1)]"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${c.isActive ? 'bg-emerald-400' : 'bg-red-400'}`} />
                      {c.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-gray-400 text-xs">
                    {new Date(c.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 flex items-center gap-4">
                    <Link
                      href={`/companies/${c.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-sm font-semibold text-violet-400 transition-colors hover:text-violet-300 hover:drop-shadow-[0_0_8px_rgba(139,92,246,0.6)]"
                    >
                      Edit
                    </Link>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleActive(c.id, c.isActive);
                      }}
                      className={`text-sm font-semibold transition-colors hover:drop-shadow-[0_0_8px_rgba(139,92,246,0.6)] ${
                        c.isActive ? "text-yellow-500 hover:text-yellow-400" : "text-emerald-400 hover:text-emerald-300"
                      }`}
                    >
                      {c.isActive ? "Suspend" : "Activate"}
                    </button>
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
