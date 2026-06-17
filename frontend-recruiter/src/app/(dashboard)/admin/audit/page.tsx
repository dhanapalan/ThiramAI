"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import Link from "next/link";

interface AuditEvent {
  id: string; user_id: string | null; user_email: string | null; user_name: string | null;
  action: string; resource: string; resource_id: string | null;
  ip_address: string | null; metadata: Record<string, unknown> | null; created_at: string;
}
interface Pagination { page: number; limit: number; total: number; totalPages: number; }

const ACTION_COLOR: Record<string, string> = {
  login: "bg-green-100 text-green-700", logout: "bg-gray-100 text-gray-600",
  register: "bg-blue-100 text-blue-700", access_denied: "bg-red-100 text-red-700",
  suspicious_refresh: "bg-orange-100 text-orange-700",
};

export default function AdminAuditPage() {
  const [events,     setEvents]     = useState<AuditEvent[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [filters,    setFilters]    = useState({ userId: "", action: "", resource: "", from: "", to: "" });
  const [page,       setPage]       = useState(1);
  const [expanded,   setExpanded]   = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), limit: "50" });
      if (filters.userId)   p.set("userId",   filters.userId);
      if (filters.action)   p.set("action",   filters.action);
      if (filters.resource) p.set("resource", filters.resource);
      if (filters.from)     p.set("from",     filters.from);
      if (filters.to)       p.set("to",       filters.to);
      const data = await api.get<{ events: AuditEvent[]; pagination: Pagination }>(`/admin/audit?${p}`);
      setEvents(data.events);
      setPagination(data.pagination);
    } catch {
      //
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [page]); // eslint-disable-line

  const handleFilter = (e: React.FormEvent) => { e.preventDefault(); setPage(1); load(); };

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Audit Log</h1>
            <p className="text-sm text-gray-500">{pagination ? `${pagination.total} events` : ""}</p>
          </div>
          <Link href="/admin" className="text-sm text-indigo-600 hover:underline">← Admin Overview</Link>
        </div>

        {/* Filters */}
        <form onSubmit={handleFilter} className="flex flex-wrap gap-3">
          {[
            { key: "action",   placeholder: "Filter by action…" },
            { key: "resource", placeholder: "Filter by resource…" },
            { key: "userId",   placeholder: "Filter by user ID…" },
          ].map(({ key, placeholder }) => (
            <input
              key={key}
              value={(filters as any)[key]}
              onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value }))}
              placeholder={placeholder}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          ))}
          <input type="date" value={filters.from}
            onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <input type="date" value={filters.to}
            onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button type="submit"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            Apply
          </button>
          <button type="button"
            onClick={() => { setFilters({ userId: "", action: "", resource: "", from: "", to: "" }); setPage(1); load(); }}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">
            Clear
          </button>
        </form>

        {/* Events list */}
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex h-32 items-center justify-center text-gray-400">Loading…</div>
          ) : events.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-gray-400">No audit events found</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-left">
                <tr>
                  {["Time", "User", "Action", "Resource", "IP", "Details"].map((h) => (
                    <th key={h} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {events.map((e) => (
                  <>
                    <tr key={e.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(e.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        {e.user_name ? (
                          <>
                            <p className="font-medium text-gray-800">{e.user_name}</p>
                            <p className="text-xs text-gray-400">{e.user_email}</p>
                          </>
                        ) : (
                          <span className="text-gray-400 text-xs">System</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_COLOR[e.action] ?? "bg-gray-100 text-gray-600"}`}>
                          {e.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {e.resource}
                        {e.resource_id && <span className="ml-1 text-xs text-gray-400">#{e.resource_id.slice(0, 8)}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 font-mono">{e.ip_address ?? "—"}</td>
                      <td className="px-4 py-3">
                        {e.metadata && Object.keys(e.metadata).length > 0 && (
                          <button
                            onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                            className="text-xs text-indigo-600 hover:underline"
                          >
                            {expanded === e.id ? "Hide" : "View"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {expanded === e.id && e.metadata && (
                      <tr key={`${e.id}-meta`} className="bg-gray-50">
                        <td colSpan={6} className="px-4 py-3">
                          <pre className="text-xs text-gray-700 whitespace-pre-wrap break-all font-mono bg-gray-100 rounded p-2">
                            {JSON.stringify(e.metadata, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-sm">
            <p className="text-gray-500">Page {pagination.page} of {pagination.totalPages} ({pagination.total} events)</p>
            <div className="flex gap-2">
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}
                className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-gray-50">Prev</button>
              <button disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}
                className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-gray-50">Next</button>
            </div>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
