"use client";

import { useEffect, useState, useCallback, useRef } from "react";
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
  streams: string[];
  status: string;
  plan: string | null;
  created_at: string;
  user_count: number;
  job_count: number;
  active_job_count: number;
  application_count: number;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface StreamOption { slug: string; name: string; icon: string; }

// ─── Constants ────────────────────────────────────────────────────────────────
const STATUS_TABS = [
  { value: "",           label: "All" },
  { value: "active",     label: "Active" },
  { value: "trial",      label: "Trial" },
  { value: "suspended",  label: "Suspended" },
  { value: "inactive",   label: "Inactive" },
] as const;

const STATUS_BADGE: Record<string, { bg: string; dot: string }> = {
  active:    { bg: "bg-green-100 text-green-700",  dot: "bg-green-500"  },
  trial:     { bg: "bg-amber-100 text-amber-700",  dot: "bg-amber-400"  },
  suspended: { bg: "bg-red-100 text-red-700",      dot: "bg-red-500"    },
  inactive:  { bg: "bg-gray-100 text-gray-500",    dot: "bg-gray-400"   },
};

const PLAN_BADGE: Record<string, string> = {
  starter:    "border-blue-200   bg-blue-50   text-blue-700",
  growth:     "border-purple-200 bg-purple-50 text-purple-700",
  enterprise: "border-indigo-200 bg-indigo-50 text-indigo-700",
};

const AVATAR_COLORS = [
  "bg-indigo-500", "bg-blue-500", "bg-violet-500",
  "bg-pink-500",   "bg-teal-500", "bg-orange-500",
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function initials(name: string) {
  return name.split(" ").slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
}
function avatarColor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AdminCompaniesPage() {
  const [companies,   setCompanies]   = useState<Company[]>([]);
  const [pagination,  setPagination]  = useState<Pagination | null>(null);
  const [streams,     setStreams]      = useState<StreamOption[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [search,      setSearch]      = useState("");
  const [statusTab,   setStatusTab]   = useState("");
  const [planFilter,  setPlanFilter]  = useState("");
  const [streamFilter,setStreamFilter]= useState("");
  const [page,        setPage]        = useState(1);
  const [actionId,    setActionId]    = useState<string | null>(null);
  const [openMenu,    setOpenMenu]    = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load stream options from job categories
  useEffect(() => {
    api.get<StreamOption[]>("/config/job-categories")
      .then(setStreams)
      .catch(() => {});
  }, []);

  const load = useCallback(async (q: string, st: string, pl: string, sm: string, pg: number) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(pg), limit: "20" });
      if (q)  params.set("q",      q);
      if (st) params.set("status", st);
      if (pl) params.set("plan",   pl);
      if (sm) params.set("stream", sm);
      const data = await api.get<{ companies: Company[]; pagination: Pagination }>(
        `/admin/companies?${params}`
      );
      setCompanies(data.companies);
      setPagination(data.pagination);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(search, statusTab, planFilter, streamFilter, page);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusTab, planFilter, streamFilter, page]);

  function handleSearchChange(val: string) {
    setSearch(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { setPage(1); load(val, statusTab, planFilter, streamFilter, 1); }, 400);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setPage(1);
    load(search, statusTab, planFilter, streamFilter, 1);
  }

  function clearFilters() {
    setSearch(""); setStatusTab(""); setPlanFilter(""); setStreamFilter(""); setPage(1);
    load("", "", "", "", 1);
  }

  async function quickAction(id: string, newStatus: "suspended" | "active" | "inactive") {
    setActionId(id);
    setOpenMenu(null);
    try {
      await api.patch(`/admin/companies/${id}`, { status: newStatus });
      setCompanies((prev) => prev.map((c) => c.id === id ? { ...c, status: newStatus } : c));
    } catch {
      // silent
    } finally {
      setActionId(null);
    }
  }

  async function deleteCompany(id: string, name: string) {
    if (!confirm(`Permanently deactivate "${name}"? This will disable all their users.`)) return;
    setOpenMenu(null);
    await quickAction(id, "inactive");
  }

  const hasFilters = !!(search || statusTab || planFilter || streamFilter);
  const total      = pagination?.total ?? 0;
  const statusCounts = {
    active:    companies.filter((c) => c.status === "active").length,
    trial:     companies.filter((c) => c.status === "trial").length,
    suspended: companies.filter((c) => c.status === "suspended").length,
  };

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-5" onClick={() => setOpenMenu(null)}>

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Companies</h1>
            <p className="mt-0.5 text-sm text-gray-500">Manage tenants, plans, and industry streams.</p>
          </div>
          <Link href="/admin" className="self-start mt-1 text-sm font-medium text-indigo-600 hover:underline">
            ← Admin Overview
          </Link>
        </div>

        {/* ── Summary strip ───────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Total",     value: total,                   dot: "bg-gray-400",   color: "text-gray-800"  },
            { label: "Active",    value: statusCounts.active,     dot: "bg-green-500",  color: "text-green-700" },
            { label: "Trial",     value: statusCounts.trial,      dot: "bg-amber-400",  color: "text-amber-700" },
            { label: "Suspended", value: statusCounts.suspended,  dot: "bg-red-500",    color: "text-red-700"   },
          ].map((s) => (
            <div key={s.label} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.dot}`} />
              <div>
                <p className={`text-xl font-bold leading-none ${s.color}`}>{s.value}</p>
                <p className="mt-0.5 text-xs text-gray-500">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ── Filters ─────────────────────────────────────────────────────── */}
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">

          {/* Row 1: Search + Plan + Stream */}
          <div className="flex flex-wrap gap-2">
            <form onSubmit={handleSearchSubmit} className="relative flex min-w-[220px] flex-1">
              <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
              </svg>
              <input
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search name, slug, or domain…"
                aria-label="Search companies"
                className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-8 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              {search && (
                <button type="button" onClick={() => handleSearchChange("")} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">×</button>
              )}
            </form>

            {/* Plan filter */}
            <select
              value={planFilter}
              onChange={(e) => { setPlanFilter(e.target.value); setPage(1); }}
              aria-label="Filter by plan"
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Plans</option>
              <option value="starter">Starter</option>
              <option value="growth">Growth</option>
              <option value="enterprise">Enterprise</option>
            </select>

            {/* Stream filter */}
            <select
              value={streamFilter}
              onChange={(e) => { setStreamFilter(e.target.value); setPage(1); }}
              aria-label="Filter by industry stream"
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Streams</option>
              {streams.map((s) => (
                <option key={s.slug} value={s.slug}>{s.icon} {s.name}</option>
              ))}
            </select>

            {hasFilters && (
              <button type="button" onClick={clearFilters} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-500 hover:bg-gray-50">
                Clear filters
              </button>
            )}
          </div>

          {/* Row 2: Status tab pills */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            {STATUS_TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => { setStatusTab(t.value); setPage(1); }}
                className={`rounded-full border px-3.5 py-1 text-xs font-medium transition-colors ${
                  statusTab === t.value
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-gray-300 bg-white text-gray-600 hover:border-indigo-400 hover:text-indigo-600"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Table ───────────────────────────────────────────────────────── */}
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          {loading ? (
            <div className="flex h-44 items-center justify-center gap-2 text-sm text-gray-400">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Loading…
            </div>
          ) : companies.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center text-sm text-gray-400">
              <span className="mb-2 text-3xl">🏢</span>
              No companies found
              {hasFilters && (
                <button type="button" onClick={clearFilters} className="mt-2 text-xs text-indigo-600 hover:underline">Clear filters</button>
              )}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-left">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500 min-w-[200px]">Company</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Streams</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Status</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Plan</th>
                  <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-gray-500">Users</th>
                  <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-gray-500">Active Jobs</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Created</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {companies.map((c) => {
                  const badge = STATUS_BADGE[c.status] ?? STATUS_BADGE.inactive;
                  const streamList = c.streams ?? [];
                  const visibleStreams = streamList.slice(0, 2);
                  const extraStreams  = streamList.length - 2;
                  const streamLabels  = Object.fromEntries(streams.map((s) => [s.slug, `${s.icon} ${s.name}`]));

                  return (
                    <tr key={c.id} className="group hover:bg-gray-50 transition-colors">

                      {/* Company: logo + name + tagline + domain */}
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          {c.logo_url ? (
                            <img src={c.logo_url} alt={c.name} className="h-9 w-9 shrink-0 rounded-lg object-contain border border-gray-100" />
                          ) : (
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white ${avatarColor(c.name)}`}>
                              {initials(c.name)}
                            </span>
                          )}
                          <div className="min-w-0">
                            <Link
                              href={`/admin/companies/${c.id}`}
                              className="font-medium text-gray-900 hover:text-indigo-600 group-hover:underline leading-tight"
                            >
                              {c.name}
                            </Link>
                            {c.tagline && (
                              <p className="mt-0.5 text-xs text-gray-400 truncate max-w-[180px]">{c.tagline}</p>
                            )}
                            {c.domain && (
                              <p className="text-xs text-gray-400 font-mono">{c.domain}</p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Streams */}
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {visibleStreams.length > 0 ? (
                            <>
                              {visibleStreams.map((slug) => (
                                <span key={slug} className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-xs text-indigo-700 whitespace-nowrap">
                                  {streamLabels[slug] ?? slug}
                                </span>
                              ))}
                              {extraStreams > 0 && (
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">+{extraStreams}</span>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${badge.bg}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                          {c.status}
                        </span>
                      </td>

                      {/* Plan */}
                      <td className="px-4 py-3">
                        {c.plan ? (
                          <span className={`rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${PLAN_BADGE[c.plan] ?? "border-gray-200 bg-gray-50 text-gray-600"}`}>
                            {c.plan}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>

                      {/* Metrics */}
                      <td className="px-4 py-3 text-center font-medium text-gray-700">{c.user_count}</td>
                      <td className="px-4 py-3 text-center font-medium text-gray-700">{c.active_job_count ?? 0}</td>

                      {/* Created */}
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(c.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Link
                            href={`/admin/companies/${c.id}`}
                            className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                          >
                            👁 View
                          </Link>
                          <Link
                            href={`/admin/companies/${c.id}?mode=edit`}
                            className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100"
                          >
                            ✏ Edit
                          </Link>

                          {/* ⋮ More dropdown */}
                          <div className="relative">
                            <button
                              type="button"
                              disabled={actionId === c.id}
                              onClick={() => setOpenMenu((prev) => (prev === c.id ? null : c.id))}
                              className="rounded px-2 py-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40"
                              aria-label="More actions"
                            >
                              {actionId === c.id ? "…" : "⋮"}
                            </button>

                            {openMenu === c.id && (
                              <div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                                {c.status !== "suspended" ? (
                                  <button
                                    type="button"
                                    onClick={() => quickAction(c.id, "suspended")}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-xs text-red-600 hover:bg-red-50"
                                  >
                                    🚫 Suspend
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => quickAction(c.id, "active")}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-xs text-green-600 hover:bg-green-50"
                                  >
                                    ✅ Activate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deleteCompany(c.id, c.name)}
                                  className="flex w-full items-center gap-2 px-3 py-2 text-xs text-gray-500 hover:bg-gray-50"
                                >
                                  🗑 Deactivate
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Pagination ──────────────────────────────────────────────────── */}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-sm">
            <p className="text-gray-500">
              Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total} companies
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
              >
                ← Prev
              </button>
              {Array.from({ length: Math.min(pagination.totalPages, 5) }, (_, i) => i + 1).map((pg) => (
                <button
                  key={pg}
                  type="button"
                  onClick={() => setPage(pg)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    page === pg
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-gray-300 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {pg}
                </button>
              ))}
              {pagination.totalPages > 5 && <span className="px-1 text-gray-400">…</span>}
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
              >
                Next →
              </button>
            </div>
          </div>
        )}

      </div>
    </RoleGuard>
  );
}
