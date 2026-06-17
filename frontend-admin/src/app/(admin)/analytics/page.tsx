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

interface StatsResponse {
  overview: Overview;
  applicationsByStatus: StatusCount[];
  candidateTrend: { day: string; count: number }[];
}

export default function AnalyticsPage() {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<StatsResponse>("/admin/stats")
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const o = stats?.overview;

  // Compute interview completion rate
  const interviewRate = o && parseInt(o.total_interviews, 10) > 0
    ? Math.round((parseInt(o.completed_interviews, 10) / parseInt(o.total_interviews, 10)) * 100)
    : 0;

  // Compute hire rate from applications
  const hireRate = o && parseInt(o.total_applications, 10) > 0
    ? Math.round((parseInt(o.total_hired, 10) / parseInt(o.total_applications, 10)) * 100)
    : 0;

  // Candidate trend — last 7 days sum
  const trend7d = stats?.candidateTrend
    ?.slice(-7)
    .reduce((s, d) => s + d.count, 0) ?? 0;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Usage Analytics</h1>
        <p className="text-sm text-gray-500">Platform-wide usage metrics and performance</p>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          {/* Key metrics */}
          <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Active Companies"     value={parseInt(o?.active_companies ?? "0", 10)} />
            <StatCard label="New Candidates (30d)" value={parseInt(o?.applications_30d ?? "0", 10)} />
            <StatCard label="Interview Completion" value={`${interviewRate}%`} />
            <StatCard label="Hire Rate"            value={`${hireRate}%`} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Applications by status */}
            <div className="rounded-xl border border-gray-800 bg-gray-900 p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Applications by Stage</h2>
              {!stats?.applicationsByStatus?.length ? (
                <p className="text-sm text-gray-500">No application data yet.</p>
              ) : (
                <div className="space-y-3">
                  {stats.applicationsByStatus.map(s => {
                    const total = stats.applicationsByStatus.reduce((a, x) => a + x.count, 0);
                    const pct = total > 0 ? Math.round((s.count / total) * 100) : 0;
                    return (
                      <div key={s.status}>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-gray-300 capitalize">{s.status}</span>
                          <span className="text-gray-500">{s.count} ({pct}%)</span>
                        </div>
                        <progress
                          value={pct}
                          max={100}
                          aria-label={`${s.status}: ${pct}%`}
                          className="block h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-gray-800 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-violet-600 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-violet-600"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Platform overview */}
            <div className="rounded-xl border border-gray-800 bg-gray-900 p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Platform Totals</h2>
              <dl className="space-y-3">
                {[
                  { label: "Total Companies",   value: o?.total_companies ?? "—" },
                  { label: "Total Users",        value: o?.total_users ?? "—" },
                  { label: "Total Candidates",   value: o?.total_candidates ?? "—" },
                  { label: "Total Jobs",         value: o?.total_jobs ?? "—" },
                  { label: "Open Jobs",          value: o?.open_jobs ?? "—" },
                  { label: "Total Interviews",   value: o?.total_interviews ?? "—" },
                  { label: "Total Hired",        value: o?.total_hired ?? "—" },
                  { label: "New Candidates (7d)", value: trend7d },
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between border-b border-gray-800 pb-2 last:border-0 last:pb-0">
                    <dt className="text-sm text-gray-400">{label}</dt>
                    <dd className="text-sm font-semibold text-white">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* Candidate trend */}
          {stats?.candidateTrend && stats.candidateTrend.length > 0 && (
            <div className="mt-4 rounded-xl border border-gray-800 bg-gray-900 p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">New Candidates — Last 30 Days</h2>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {stats.candidateTrend.map(d => {
                  const max = Math.max(...stats.candidateTrend.map(x => x.count), 1);
                  return (
                    <div key={d.day} className="flex items-center gap-3">
                      <span className="w-24 shrink-0 text-right text-xs text-gray-400 font-mono">{d.day}</span>
                      <progress
                        value={d.count}
                        max={max}
                        aria-label={`${d.day}: ${d.count} candidates`}
                        className="flex-1 h-2 overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-gray-800 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-violet-600 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-violet-600"
                      />
                      <span className="w-6 shrink-0 text-xs text-gray-500 tabular-nums">{d.count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
