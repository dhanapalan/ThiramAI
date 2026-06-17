"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface LogEntry {
  id: string;
  userId: string;
  userName?: string;
  action: string;
  resource: string | null;
  resourceId?: string;
  details?: string;
  ip?: string;
  createdAt: string;
}

export default function SystemLogsPage() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    api
      .get<LogEntry[]>("/audit")
      .then((data) => setLogs(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  }, []);

  const filteredLogs = filter
    ? logs.filter(
        (l) =>
          l.action.toLowerCase().includes(filter.toLowerCase()) ||
          (l.resource || "").toLowerCase().includes(filter.toLowerCase()) ||
          (l.userName || "").toLowerCase().includes(filter.toLowerCase())
      )
    : logs;

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">System Logs</h1>
          <p className="text-sm text-gray-500">Complete audit trail across the platform</p>
        </div>
        <input
          type="text"
          placeholder="Filter logs…"
          className="rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white placeholder-gray-500"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-xl border border-gray-800 bg-gray-900 p-8 text-center">
          <p className="text-gray-500">No log entries found.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-800">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-800 bg-gray-900/50">
              <tr>
                <th className="px-4 py-3 font-medium text-gray-400">Timestamp</th>
                <th className="px-4 py-3 font-medium text-gray-400">User</th>
                <th className="px-4 py-3 font-medium text-gray-400">Action</th>
                <th className="px-4 py-3 font-medium text-gray-400">Resource</th>
                <th className="px-4 py-3 font-medium text-gray-400">Resource ID</th>
                <th className="px-4 py-3 font-medium text-gray-400">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/50">
              {filteredLogs.map((entry) => (
                <tr key={entry.id} className="bg-gray-900 hover:bg-gray-800/50">
                  <td className="px-4 py-2 text-xs text-gray-400">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 text-gray-300">{entry.userName || entry.userId}</td>
                  <td className="px-4 py-2">
                    <span className="rounded bg-gray-800 px-2 py-0.5 text-xs font-medium text-violet-400">
                      {entry.action}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-gray-400">{entry.resource}</td>
                  <td className="px-4 py-2 font-mono text-xs text-gray-500">
                    {entry.resourceId ? entry.resourceId.slice(0, 8) : "—"}
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-500">{entry.ip || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
