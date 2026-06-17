"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { StatCard } from "@/components/stat-card";

interface Overview {
  total_companies: string;
  active_companies: string;
  total_users: string;
  active_users: string;
  total_candidates: string;
  total_jobs: string;
  open_jobs: string;
  total_applications: string;
  applications_30d: string;
  total_interviews: string;
  completed_interviews: string;
  total_hired: string;
}

interface StatusCount { status: string; count: number }
interface AuditEntry { id: string; action: string; resource: string | null; created_at: string }

interface StatsResponse {
  overview: Overview;
  applicationsByStatus: StatusCount[];
  candidateTrend: { day: string; count: number }[];
}

export default function PlatformDashboard() {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [recentAudit, setRecentAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<
    { name: string; status: "Healthy" | "Degraded" | "Offline"; loading: boolean }[]
  >([
    { name: "API Gateway", status: "Offline", loading: true },
    { name: "Interview Service", status: "Offline", loading: true },
    { name: "AI Services", status: "Offline", loading: true },
    { name: "Proctoring Services", status: "Offline", loading: true },
    { name: "PostgreSQL", status: "Offline", loading: true },
    { name: "Redis", status: "Offline", loading: true },
  ]);

  useEffect(() => {
    Promise.all([
      api.get<StatsResponse>("/admin/stats").catch(() => null),
      api.get<{ entries: AuditEntry[] }>("/admin/audit?limit=10").catch(() => ({ entries: [] })),
    ]).then(([s, audit]) => {
      setStats(s);
      setRecentAudit((audit as any).entries ?? (Array.isArray(audit) ? audit : []));
    }).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;

    const runChecks = async () => {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
      const healthUrl = apiBase.replace(/\/api\/?$/, "/health");

      const [
        gatewayRes,
        postgresRes,
        redisRes,
        aiRes,
        interviewRes,
        proctoringRes
      ] = await Promise.all([
        fetch(healthUrl)
          .then(async (res) => (res.ok && (await res.json()).status === "ok" ? "Healthy" : "Degraded"))
          .catch(() => "Offline"),
        api.get<any>("/admin/stats")
          .then((res) => (res && res.overview ? "Healthy" : "Degraded"))
          .catch(() => "Offline"),
        api.get<any>("/admin/queue-health")
          .then((res) => (res && res.queues ? "Healthy" : "Degraded"))
          .catch(() => "Offline"),
        api.get<any>("/config/ai-models")
          .then((res) => (Array.isArray(res) ? "Healthy" : "Degraded"))
          .catch(() => "Offline"),
        api.get<any>("/interviews?limit=1")
          .then((res) => (res && res.interviews ? "Healthy" : "Degraded"))
          .catch(() => "Offline"),
        api.get<any>("/proctoring/health")
          .then((res) => (res && res.status === "ok" ? "Healthy" : "Degraded"))
          .catch(() => "Offline")
      ]);

      if (!active) return;

      setServices([
        { name: "API Gateway", status: gatewayRes as any, loading: false },
        { name: "Interview Service", status: interviewRes as any, loading: false },
        { name: "AI Services", status: aiRes as any, loading: false },
        { name: "Proctoring Services", status: proctoringRes as any, loading: false },
        { name: "PostgreSQL", status: postgresRes as any, loading: false },
        { name: "Redis", status: redisRes as any, loading: false },
      ]);
    };

    runChecks();
    const interval = setInterval(runChecks, 15000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const o = stats?.overview;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Platform Dashboard</h1>
        <p className="text-sm text-gray-500">System-wide overview of ThiramAI</p>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          {/* KPI Stats */}
          <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-6">
            <StatCard label="Companies"    value={parseInt(o?.active_companies ?? "0", 10)}  sub={`${o?.total_companies ?? 0} total`} />
            <StatCard label="Users"        value={parseInt(o?.active_users ?? "0", 10)}       sub={`${o?.total_users ?? 0} total`} />
            <StatCard label="Candidates"   value={parseInt(o?.total_candidates ?? "0", 10)}   />
            <StatCard label="Open Jobs"    value={parseInt(o?.open_jobs ?? "0", 10)}           sub={`${o?.total_jobs ?? 0} total`} />
            <StatCard label="Applications" value={parseInt(o?.total_applications ?? "0", 10)} sub={`+${o?.applications_30d ?? 0} (30d)`} />
            <StatCard label="Hired"        value={parseInt(o?.total_hired ?? "0", 10)}         />
          </div>

          <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Applications by status */}
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl">
              <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-indigo-500/10 blur-[80px]" />
              <h2 className="mb-5 text-base font-semibold tracking-tight text-white">Applications by Stage</h2>
              {!stats?.applicationsByStatus?.length ? (
                <p className="text-sm text-gray-500 italic">No application data yet</p>
              ) : (
                <div className="space-y-3 relative z-10">
                  {stats.applicationsByStatus.map(s => {
                    const total = stats.applicationsByStatus.reduce((acc, x) => acc + x.count, 0);
                    const pct = total > 0 ? Math.round((s.count / total) * 100) : 0;
                    return (
                      <div key={s.status}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-gray-300 capitalize">{s.status}</span>
                          <span className="text-gray-500">{s.count} ({pct}%)</span>
                        </div>
                        <progress
                          value={pct}
                          max={100}
                          aria-label={`${s.status}: ${pct}%`}
                          className="block h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-black/40 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-violet-500 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-violet-500"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Service Health + Recent Activity */}
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl">
              <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-violet-500/10 blur-[80px]" />
              <h2 className="mb-5 text-base font-semibold tracking-tight text-white flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                Service Health
              </h2>
              <div className="space-y-3 relative z-10">
                {services.map((svc) => (
                  <div key={svc.name} className="flex items-center justify-between rounded-xl border border-white/5 bg-black/20 px-4 py-3">
                    <span className="text-sm font-medium text-gray-300">{svc.name}</span>
                    {svc.loading ? (
                      <span className="text-xs font-bold text-gray-500 animate-pulse">● Checking...</span>
                    ) : (
                      <span
                        className={`text-xs font-bold ${
                          svc.status === "Healthy"
                            ? "text-emerald-400"
                            : svc.status === "Degraded"
                            ? "text-amber-400"
                            : "text-rose-500"
                        }`}
                      >
                        ● {svc.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Recent Audit Activity */}
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl">
            <h2 className="mb-5 text-base font-semibold tracking-tight text-white">⚡ Recent Activity</h2>
            {recentAudit.length === 0 ? (
              <p className="text-sm text-gray-500 italic">No recent activity detected</p>
            ) : (
              <div className="space-y-2 relative z-10">
                {recentAudit.map((entry, i) => (
                  <div key={entry.id ?? i} className="flex flex-col sm:flex-row sm:items-center justify-between rounded-xl border border-white/5 bg-black/20 px-4 py-3">
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-gray-200">{entry.action}</span>
                      {entry.resource && <span className="text-xs text-gray-400 font-mono mt-0.5">{entry.resource}</span>}
                    </div>
                    <span className="text-xs text-gray-500 mt-1 sm:mt-0">
                      {entry.created_at ? new Date(entry.created_at).toLocaleString() : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
