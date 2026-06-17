"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface AuditEntry {
  id: string;
  userId: string;
  userName?: string;
  action: string;
  resource: string;
  resourceId?: string;
  ip?: string;
  createdAt: string;
}

export default function SecurityPage() {
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<AuditEntry[]>("/audit")
      .then((data) => setAudit(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      {/* Page Header */}
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white bg-gradient-to-r from-white via-gray-200 to-gray-400 bg-clip-text text-transparent">
          Security &amp; Audit
        </h1>
        <p className="mt-2 text-sm text-gray-400">
          Monitor active session parameters, track sensitive tenant operations, and trace system audit events.
        </p>
      </div>

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-5 shadow-xl backdrop-blur-xl transition-all duration-300 hover:border-white/20">
          <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-violet-500/5 blur-[80px]" />
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Audit Events (24h)</p>
          <p className="mt-3 text-3xl font-extrabold text-white relative z-10">{audit.length}</p>
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-5 shadow-xl backdrop-blur-xl transition-all duration-300 hover:border-white/20">
          <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-rose-500/5 blur-[80px]" />
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Failed Logins (24h)</p>
          <p className="mt-3 text-3xl font-extrabold text-rose-400 relative z-10">
            {audit.filter((a) => a.action === "login_failed").length}
          </p>
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-5 shadow-xl backdrop-blur-xl transition-all duration-300 hover:border-white/20">
          <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-indigo-500/5 blur-[80px]" />
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Active Sessions</p>
          <p className="mt-3 text-3xl font-extrabold text-gray-400 relative z-10">—</p>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-2xl backdrop-blur-xl">
        <div className="border-b border-white/10 bg-black/20 px-6 py-4">
          <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-violet-400 animate-pulse" />
            🛡️ Recent System Audit Log
          </h2>
        </div>
        
        {loading ? (
          <p className="py-16 text-center text-sm text-gray-400 animate-pulse">Loading security events…</p>
        ) : audit.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-500 italic">No security events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-white/10 bg-black/20 text-left text-xs font-bold uppercase tracking-wider text-gray-400">
                <tr>
                  <th className="px-6 py-4">Time</th>
                  <th className="px-6 py-4">User</th>
                  <th className="px-6 py-4">Action</th>
                  <th className="px-6 py-4">Resource</th>
                  <th className="px-6 py-4">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {audit.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/5 transition-colors duration-150">
                    <td className="px-6 py-4 text-xs font-mono text-gray-400">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4 font-semibold text-white">
                      {entry.userName || entry.userId}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center rounded-full bg-violet-500/10 border border-violet-500/20 px-2.5 py-0.5 text-xs font-semibold text-violet-400 shadow-sm">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-300 font-medium">
                      {entry.resource}
                    </td>
                    <td className="px-6 py-4 text-xs font-mono text-gray-500">
                      {entry.ip || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
