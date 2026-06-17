"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface BgvDetail {
  id: string;
  candidate_name: string;
  candidate_email: string;
  job_title: string | null;
  type: string;
  status: string;
  notes: string | null;
  report_url: string | null;
  vendor_name: string | null;
  vendor_ref: string | null;
  metadata: Record<string, unknown> | null;
  assigned_to_name: string | null;
  assigned_to_email: string | null;
  requested_by_name: string | null;
  requested_by_email: string | null;
  created_at: string;
  initiated_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

const STATUS_STYLE: Record<string, string> = {
  pending:     "bg-yellow-100 text-yellow-700",
  in_progress: "bg-blue-100 text-blue-700",
  completed:   "bg-green-100 text-green-700",
  failed:      "bg-red-100 text-red-700",
};

const BGV_STATUSES = ["pending", "in_progress", "completed", "failed"];

function TimelineStep({ label, time, done }: { label: string; time?: string | null; done: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <div className={`mt-0.5 h-5 w-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${
        done ? "border-green-500 bg-green-500" : "border-gray-300 bg-white"
      }`}>
        {done && (
          <svg className="h-3 w-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
          </svg>
        )}
      </div>
      <div>
        <p className={`text-sm font-medium ${done ? "text-gray-900" : "text-gray-400"}`}>{label}</p>
        {time && <p className="text-xs text-gray-400">{new Date(time).toLocaleString()}</p>}
      </div>
    </div>
  );
}

export default function BgvDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const canManage       = hasPermission("manage_bgv");
  const canSubmitReport = hasPermission("submit_bgv_report");

  const [bgv, setBgv]           = useState<BgvDetail | null>(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");

  // Assign
  const [assignEmail, setAssignEmail] = useState("");
  const [assigning, setAssigning]     = useState(false);

  // Status update
  const [newStatus, setNewStatus] = useState("");
  const [statusNotes, setStatusNotes] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Report submission
  const [reportUrl, setReportUrl]   = useState("");
  const [reportNotes, setReportNotes] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  // Initiate
  const [initiating, setInitiating] = useState(false);

  const fetch = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.get<BgvDetail>(`/bgv/${id}`);
      setBgv(d);
      setNewStatus(d.status);
    } catch {
      setError("BGV request not found");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { fetch(); }, [fetch]);

  const handleInitiate = async () => {
    setInitiating(true);
    try {
      await api.patch(`/bgv/${id}/initiate`, { vendorName: "internal" });
      await fetch();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to initiate");
    } finally {
      setInitiating(false);
    }
  };

  const handleAssign = async () => {
    if (!assignEmail.trim()) return;
    setAssigning(true);
    try {
      // Lookup user by email to get ID — for simplicity, prompt for ID directly
      await api.patch(`/bgv/${id}/assign`, { assignedTo: assignEmail.trim() });
      setAssignEmail("");
      await fetch();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to assign");
    } finally {
      setAssigning(false);
    }
  };

  const handleStatusUpdate = async () => {
    setUpdatingStatus(true);
    try {
      await api.patch(`/bgv/${id}/status`, { status: newStatus, notes: statusNotes || undefined });
      setStatusNotes("");
      await fetch();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to update status");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!reportUrl.trim()) return;
    setSubmittingReport(true);
    try {
      await api.post(`/bgv/${id}/report`, { reportUrl: reportUrl.trim(), notes: reportNotes || undefined });
      setReportUrl("");
      setReportNotes("");
      await fetch();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to submit report");
    } finally {
      setSubmittingReport(false);
    }
  };

  if (loading) return <div className="flex h-40 items-center justify-center text-gray-400">Loading…</div>;
  if (error || !bgv) return <div className="p-6 text-red-500">{error || "Not found"}</div>;

  const timelineDone = (step: string) => {
    const order = ["pending", "in_progress", "completed"];
    return order.indexOf(bgv.status) >= order.indexOf(step) || bgv.status === "failed";
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{bgv.candidate_name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[bgv.status] ?? "bg-gray-100 text-gray-600"}`}>
              {bgv.status.replace("_", " ")}
            </span>
          </div>
          <p className="text-sm text-gray-500">
            {bgv.candidate_email}
            {bgv.job_title && <> · {bgv.job_title}</>}
          </p>
        </div>
        <Link href="/bgv/requests" className="text-sm text-indigo-600 hover:underline">← Back</Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left — details + actions */}
        <div className="lg:col-span-2 space-y-5">

          {/* Details card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">Details</h2>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              {[
                { label: "Check Type",   value: bgv.type,                  cap: true },
                { label: "Vendor",       value: bgv.vendor_name ?? "—",    cap: true },
                { label: "Vendor Ref",   value: bgv.vendor_ref ?? "—",     mono: true },
                { label: "Requested by", value: bgv.requested_by_name ?? "—" },
                { label: "Assigned to",  value: bgv.assigned_to_name ?? "Unassigned" },
                { label: "Requested",    value: new Date(bgv.created_at).toLocaleString() },
              ].map(({ label, value, cap, mono }) => (
                <div key={label}>
                  <dt className="text-xs text-gray-500">{label}</dt>
                  <dd className={`font-medium text-gray-900 mt-0.5 ${cap ? "capitalize" : ""} ${mono ? "font-mono text-xs" : ""}`}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            {bgv.notes && (
              <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                <p className="text-xs font-medium text-gray-500 mb-1">Notes</p>
                {bgv.notes}
              </div>
            )}
          </div>

          {/* Report */}
          {bgv.report_url ? (
            <div className="rounded-xl border border-green-200 bg-green-50 p-4">
              <p className="text-sm font-semibold text-green-800 mb-2">Report Available</p>
              <a href={bgv.report_url} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-green-700 hover:underline">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
                Open Report
              </a>
            </div>
          ) : null}

          {/* Vendor metadata */}
          {bgv.metadata && Object.keys(bgv.metadata).length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Vendor Payload</h2>
              <pre className="text-xs text-gray-600 bg-gray-50 rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(bgv.metadata, null, 2)}
              </pre>
            </div>
          )}

          {/* Actions */}
          {(canManage || canSubmitReport) && bgv.status !== "completed" && bgv.status !== "failed" && (
            <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-5">
              <h2 className="text-sm font-semibold text-gray-700">Actions</h2>

              {/* Initiate (recruiter only) */}
              {canManage && bgv.status === "pending" && (
                <div>
                  <p className="text-xs text-gray-500 mb-2">Send request to BGV vendor and mark as In Progress.</p>
                  <button type="button" onClick={handleInitiate} disabled={initiating}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                    {initiating ? "Initiating…" : "Initiate with Vendor"}
                  </button>
                </div>
              )}

              {/* Assign (recruiter only) */}
              {canManage && (
                <div>
                  <label htmlFor="assignId" className="text-xs font-medium text-gray-600">Assign to BGV Partner (user ID)</label>
                  <div className="mt-1 flex gap-2">
                    <input id="assignId" type="text" value={assignEmail}
                      onChange={e => setAssignEmail(e.target.value)}
                      placeholder="User UUID"
                      className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button type="button" onClick={handleAssign} disabled={assigning || !assignEmail.trim()}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                      {assigning ? "Saving…" : "Assign"}
                    </button>
                  </div>
                </div>
              )}

              {/* Status update */}
              <div>
                <label htmlFor="bstatus" className="text-xs font-medium text-gray-600">Update Status</label>
                <div className="mt-1 flex gap-2">
                  <select id="bstatus" value={newStatus}
                    onChange={e => setNewStatus(e.target.value)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    {BGV_STATUSES.map(s => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                  </select>
                  <button type="button" onClick={handleStatusUpdate} disabled={updatingStatus || newStatus === bgv.status}
                    className="rounded-lg bg-gray-700 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50">
                    {updatingStatus ? "Saving…" : "Update"}
                  </button>
                </div>
                <textarea value={statusNotes} onChange={e => setStatusNotes(e.target.value)}
                  rows={2} placeholder="Add notes (optional)…"
                  className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Submit report */}
              <div>
                <label htmlFor="rurl" className="text-xs font-medium text-gray-600">Submit Report URL</label>
                <div className="mt-1 space-y-2">
                  <input id="rurl" type="url" value={reportUrl}
                    onChange={e => setReportUrl(e.target.value)}
                    placeholder="https://…"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                  <input type="text" value={reportNotes}
                    onChange={e => setReportNotes(e.target.value)}
                    placeholder="Report summary (optional)"
                    aria-label="Report summary"
                    title="Report summary"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                  <button type="button" onClick={handleSubmitReport}
                    disabled={submittingReport || !reportUrl.trim()}
                    className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50">
                    {submittingReport ? "Submitting…" : "Submit Report"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right — timeline */}
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm h-fit">
          <h2 className="text-sm font-semibold text-gray-700 mb-5">Status Timeline</h2>
          <div className="space-y-5 relative before:absolute before:left-[9px] before:top-1 before:bottom-1 before:w-0.5 before:bg-gray-200">
            <TimelineStep label="Request Created" time={bgv.created_at} done={true} />
            <TimelineStep label="In Progress"     time={bgv.initiated_at} done={["in_progress","completed","failed"].includes(bgv.status)} />
            <TimelineStep
              label={bgv.status === "failed" ? "Failed" : "Completed"}
              time={bgv.completed_at}
              done={["completed","failed"].includes(bgv.status)}
            />
          </div>
          <div className="mt-6 text-xs text-gray-400">
            Last updated: {new Date(bgv.updated_at).toLocaleString()}
          </div>
        </div>
      </div>
    </div>
  );
}
