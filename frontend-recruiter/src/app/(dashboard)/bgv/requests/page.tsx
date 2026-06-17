"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import Link from "next/link";
import { useAuth } from "@/lib/auth";

interface BgvRequest {
  id: string;
  candidate_name: string;
  candidate_email: string;
  job_title: string | null;
  type: string;
  status: string;
  vendor_name: string | null;
  vendor_ref: string | null;
  assigned_to_name: string | null;
  assigned_to_email: string | null;
  report_url: string | null;
  initiated_at: string | null;
  completed_at: string | null;
  created_at: string;
}

interface ListResponse {
  requests: BgvRequest[];
  total: number;
  page: number;
  limit: number;
}

const STATUS_STYLE: Record<string, string> = {
  pending:     "bg-yellow-100 text-yellow-700",
  in_progress: "bg-blue-100 text-blue-700",
  completed:   "bg-green-100 text-green-700",
  failed:      "bg-red-100 text-red-700",
};

const BGV_TYPES = ["identity", "education", "employment", "criminal", "reference"];

export default function BgvRequestsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("manage_bgv");

  const [data, setData]           = useState<ListResponse | null>(null);
  const [loading, setLoading]     = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter]     = useState("");
  const [page, setPage]           = useState(1);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm]           = useState({ candidateId: "", jobId: "", type: "identity", notes: "" });
  const [creating, setCreating]   = useState(false);
  const [createError, setCreateError] = useState("");

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (statusFilter) params.set("status", statusFilter);
      if (typeFilter)   params.set("type",   typeFilter);
      const d = await api.get<ListResponse>(`/bgv?${params}`);
      setData(d);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, typeFilter]);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  const handleCreate = async () => {
    setCreateError("");
    if (!form.candidateId.trim()) { setCreateError("Candidate ID is required"); return; }
    setCreating(true);
    try {
      await api.post("/bgv", {
        candidateId: form.candidateId.trim(),
        jobId: form.jobId.trim() || undefined,
        type: form.type,
        notes: form.notes.trim() || undefined,
      });
      setShowCreate(false);
      setForm({ candidateId: "", jobId: "", type: "identity", notes: "" });
      await fetchRequests();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : "Failed to create request");
    } finally {
      setCreating(false);
    }
  };

  const requests = data?.requests ?? [];
  const pending    = requests.filter(r => r.status === "pending").length;
  const inProgress = requests.filter(r => r.status === "in_progress").length;
  const completed  = requests.filter(r => r.status === "completed").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Background Verification</h1>
          <p className="text-sm text-gray-500">
            {data ? `${data.total} total request${data.total !== 1 ? "s" : ""}` : "Loading…"}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            + New BGV Request
          </button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Total",       value: data?.total ?? 0,  color: "text-gray-900" },
          { label: "Pending",     value: pending,            color: "text-yellow-600" },
          { label: "In Progress", value: inProgress,         color: "text-blue-600" },
          { label: "Completed",   value: completed,          color: "text-green-600" },
        ].map(s => (
          <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4 text-center shadow-sm">
            <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-500 mt-1">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3">
        <select
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
          aria-label="Filter by status"
          title="Filter by status"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={typeFilter}
          onChange={e => { setTypeFilter(e.target.value); setPage(1); }}
          aria-label="Filter by type"
          title="Filter by type"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="">All types</option>
          {BGV_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex h-32 items-center justify-center text-gray-400">Loading…</div>
        ) : requests.length === 0 ? (
          <div className="flex h-32 items-center justify-center text-gray-400">No verification requests found.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left">
              <tr>
                {["Candidate", "Type", "Status", "Assigned To", "Vendor", "Requested", "Actions"].map(h => (
                  <th key={h} className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {requests.map(req => (
                <tr key={req.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{req.candidate_name}</p>
                    <p className="text-xs text-gray-400">{req.candidate_email}</p>
                    {req.job_title && <p className="text-xs text-blue-600">{req.job_title}</p>}
                  </td>
                  <td className="px-4 py-3 capitalize text-gray-600">{req.type}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[req.status] ?? "bg-gray-100 text-gray-600"}`}>
                      {req.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {req.assigned_to_name ?? <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {req.vendor_name ? (
                      <>
                        <p className="capitalize">{req.vendor_name}</p>
                        {req.vendor_ref && <p className="font-mono text-gray-400">{req.vendor_ref.slice(0, 8)}…</p>}
                      </>
                    ) : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {new Date(req.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <Link
                        href={`/bgv/requests/${req.id}`}
                        className="rounded px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                      >
                        View
                      </Link>
                      {req.report_url && (
                        <a
                          href={req.report_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded px-2 py-1 text-xs font-medium text-green-600 hover:bg-green-50"
                        >
                          Report
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {data && data.total > data.limit && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-gray-500">Page {page} · {data.total} total</p>
          <div className="flex gap-2">
            <button type="button" disabled={page === 1} onClick={() => setPage(p => p - 1)}
              className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-gray-50">Prev</button>
            <button type="button" disabled={page * data.limit >= data.total} onClick={() => setPage(p => p + 1)}
              className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-gray-50">Next</button>
          </div>
        </div>
      )}

      {/* Create BGV Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="mb-4 text-lg font-bold text-gray-900">New BGV Request</h2>

            {createError && (
              <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {createError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label htmlFor="cid" className="text-xs font-medium text-gray-600">Candidate ID *</label>
                <input id="cid" type="text" value={form.candidateId}
                  onChange={e => setForm(f => ({ ...f, candidateId: e.target.value }))}
                  placeholder="UUID of the candidate"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label htmlFor="jid" className="text-xs font-medium text-gray-600">Job ID (optional)</label>
                <input id="jid" type="text" value={form.jobId}
                  onChange={e => setForm(f => ({ ...f, jobId: e.target.value }))}
                  placeholder="UUID of the job"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label htmlFor="btype" className="text-xs font-medium text-gray-600">Check Type</label>
                <select id="btype" value={form.type}
                  onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                >
                  {BGV_TYPES.map(t => <option key={t} value={t} className="capitalize">{t}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="bnotes" className="text-xs font-medium text-gray-600">Notes (optional)</label>
                <textarea id="bnotes" value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  rows={2}
                  placeholder="Any instructions for the verification partner…"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button type="button" onClick={() => setShowCreate(false)}
                className="flex-1 rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">
                Cancel
              </button>
              <button type="button" onClick={handleCreate} disabled={creating}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                {creating ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
