"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import Link from "next/link";

interface QueueStats {
  name: string;
  waiting: number; active: number; completed: number;
  failed: number;  delayed: number;
}
interface HealthData { queues: QueueStats[]; fetchedAt: string; }

const QUEUE_DESCRIPTION: Record<string, string> = {
  "resume-parse": "Parses uploaded resumes via AI · 3 retries",
  "email":        "Sends all transactional emails · 5 retries",
  "ai-eval":      "Runs full AI evaluation pipeline · 3 retries",
};

function QueueCard({ q, onDrillDown }: { q: QueueStats; onDrillDown?: () => void }) {
  const total     = q.waiting + q.active + q.completed + q.failed + q.delayed;
  const failRatio = total > 0 ? (q.failed / total) * 100 : 0;
  const health    = q.failed > 10 ? "critical" : q.failed > 0 ? "warning" : "healthy";

  const healthStyles = {
    healthy:  { badge: "bg-green-100 text-green-700",  bar: "bg-green-500" },
    warning:  { badge: "bg-amber-100 text-amber-700",  bar: "bg-amber-400" },
    critical: { badge: "bg-red-100 text-red-700",      bar: "bg-red-500"   },
  }[health];

  const stats = [
    { label: "Waiting",   value: q.waiting,   color: "text-blue-600" },
    { label: "Active",    value: q.active,     color: "text-indigo-600" },
    { label: "Delayed",   value: q.delayed,    color: "text-amber-600" },
    { label: "Completed", value: q.completed,  color: "text-green-600" },
    { label: "Failed",    value: q.failed,     color: "text-red-600" },
  ];

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="font-semibold text-gray-900">{q.name}</h3>
          <p className="text-xs text-gray-500 mt-0.5">{QUEUE_DESCRIPTION[q.name] ?? ""}</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${healthStyles.badge}`}>
          {health}
        </span>
      </div>

      {/* Stats grid */}
      <div className="mt-4 grid grid-cols-5 gap-2 text-center">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg bg-gray-50 p-2">
            <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-500">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Fail-rate bar */}
      {total > 0 && (
        <div className="mt-4">
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>Failure rate</span>
            <span>{failRatio.toFixed(1)}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-gray-100">
            <div
              className={`h-2 rounded-full transition-all ${healthStyles.bar}`}
              style={{ width: `${Math.min(failRatio, 100)}%` }}
            />
          </div>
        </div>
      )}

      {q.failed > 0 && (
        <p className="mt-3 text-xs text-red-500">
          {q.failed} job{q.failed > 1 ? "s" : ""} failed — check service logs for details.
        </p>
      )}
    </div>
  );
}

export default function AdminQueuePage() {
  const [data,      setData]      = useState<HealthData | null>(null);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchHealth = useCallback(async () => {
    try {
      const d = await api.get<HealthData>("/admin/queue-health");
      setData(d);
      setError("");
    } catch {
      setError("Failed to fetch queue stats — Redis may be unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(fetchHealth, 10_000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchHealth]);

  const totals = data?.queues.reduce(
    (acc, q) => ({
      waiting:   acc.waiting   + q.waiting,
      active:    acc.active    + q.active,
      failed:    acc.failed    + q.failed,
      completed: acc.completed + q.completed,
    }),
    { waiting: 0, active: 0, failed: 0, completed: 0 }
  );

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Queue Health</h1>
            <p className="text-sm text-gray-500">
              {data ? `Last updated: ${new Date(data.fetchedAt).toLocaleTimeString()}` : "Monitoring BullMQ queues"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded"
              />
              Auto-refresh (10s)
            </label>
            <button
              onClick={fetchHealth}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Refresh
            </button>
            <Link href="/admin" className="text-sm text-indigo-600 hover:underline">← Admin</Link>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Platform totals */}
        {totals && (
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: "Total Waiting",   value: totals.waiting,   color: "text-blue-600" },
              { label: "Total Active",    value: totals.active,    color: "text-indigo-600" },
              { label: "Total Failed",    value: totals.failed,    color: "text-red-600" },
              { label: "Total Completed", value: totals.completed, color: "text-green-600" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4 text-center shadow-sm">
                <p className={`text-3xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-gray-500 mt-1">{s.label}</p>
              </div>
            ))}
          </div>
        )}

        {/* Per-queue cards */}
        {loading ? (
          <div className="flex h-32 items-center justify-center text-gray-400">Loading queue stats…</div>
        ) : data ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {data.queues.map((q) => <QueueCard key={q.name} q={q} />)}
          </div>
        ) : null}

        {/* Legend */}
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
          <p className="font-medium text-gray-800 mb-2">Queue States</p>
          <ul className="grid grid-cols-2 gap-1 text-xs">
            <li><span className="font-medium text-blue-600">Waiting</span> — jobs queued, not yet picked up</li>
            <li><span className="font-medium text-indigo-600">Active</span> — currently being processed by a worker</li>
            <li><span className="font-medium text-amber-600">Delayed</span> — scheduled for a future time</li>
            <li><span className="font-medium text-green-600">Completed</span> — successfully processed</li>
            <li><span className="font-medium text-red-600">Failed</span> — exhausted all retry attempts</li>
          </ul>
        </div>
      </div>
    </RoleGuard>
  );
}
