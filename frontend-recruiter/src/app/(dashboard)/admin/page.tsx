"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface Overview {
  total_companies: number; active_companies: number;
  total_users: number;     active_users: number;
  total_candidates: number;
  total_jobs: number;      open_jobs: number;
  total_applications: number; applications_30d: number;
  total_interviews: number;   completed_interviews: number;
  total_evaluations: number;  total_hired: number;
}

interface StatusCount  { status: string; count: number; }
interface TrendPoint   { day: string;    count: number; }
interface RecCount     { rec: string;    count: number; }

interface Stats {
  overview: Overview;
  applicationsByStatus: StatusCount[];
  candidateTrend: TrendPoint[];
  evaluationsByRecommendation: RecCount[];
}

function StatCard({
  label, value, sub, color = "blue",
}: { label: string; value: number | string; sub?: string; color?: string }) {
  const colors: Record<string, string> = {
    blue: "bg-blue-50 text-blue-700", green: "bg-green-50 text-green-700",
    purple: "bg-purple-50 text-purple-700", amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700", indigo: "bg-indigo-50 text-indigo-700",
  };
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-gray-500">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${colors[color]?.split(" ")[1] ?? "text-gray-900"}`}>
        {value}
      </p>
      {sub && <p className="mt-1 text-xs text-gray-400">{sub}</p>}
    </div>
  );
}

function MiniBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-28 shrink-0 text-sm text-gray-600 capitalize">{label}</span>
      <div className="flex-1 h-4 rounded-full bg-gray-100 overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-sm font-medium text-gray-700">{value}</span>
    </div>
  );
}

function SparkLine({ data }: { data: TrendPoint[] }) {
  if (data.length < 2) return <p className="text-sm text-gray-400">Not enough data</p>;
  const max  = Math.max(...data.map((d) => d.count), 1);
  const W = 400; const H = 80; const pad = 4;
  const pts = data.map((d, i) => {
    const x = pad + (i / (data.length - 1)) * (W - pad * 2);
    const y = H - pad - ((d.count / max) * (H - pad * 2));
    return `${x},${y}`;
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-20">
      <polyline
        points={pts.join(" ")}
        fill="none"
        stroke="#4f46e5"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

const REC_COLOR: Record<string, string> = {
  hire:   "bg-green-500",
  hold:   "bg-amber-400",
  reject: "bg-red-400",
};

export default function AdminOverviewPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  useEffect(() => {
    api.get<Stats>("/admin/stats")
      .then(setStats)
      .catch(() => setError("Failed to load stats"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="flex h-40 items-center justify-center text-gray-400">Loading…</div>;
  if (error || !stats) return <div className="p-6 text-red-500">{error || "No data"}</div>;

  const { overview: o, applicationsByStatus, candidateTrend, evaluationsByRecommendation } = stats;
  const maxAppStatus = Math.max(...applicationsByStatus.map((s) => s.count), 1);

  return (
    <RoleGuard roles={["admin"]}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Admin Dashboard</h1>
            <p className="text-sm text-gray-500">Platform-wide analytics and health</p>
          </div>
          <div className="flex gap-3">
            <Link href="/admin/companies" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50">
              Companies
            </Link>
            <Link href="/admin/users" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50">
              Users
            </Link>
            <Link href="/admin/queue" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              Queue Health
            </Link>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard label="Companies" value={o.total_companies}
            sub={`${o.active_companies} active`} color="blue" />
          <StatCard label="Users" value={o.total_users}
            sub={`${o.active_users} active`} color="indigo" />
          <StatCard label="Candidates" value={o.total_candidates}
            sub={`${o.applications_30d} apps in 30d`} color="purple" />
          <StatCard label="Open Jobs" value={o.open_jobs}
            sub={`${o.total_jobs} total`} color="amber" />
          <StatCard label="Total Applications" value={o.total_applications}
            color="blue" />
          <StatCard label="Interviews Completed" value={o.completed_interviews}
            sub={`${o.total_interviews} total`} color="green" />
          <StatCard label="AI Evaluations" value={o.total_evaluations}
            color="purple" />
          <StatCard label="Hired" value={o.total_hired}
            color="green" />
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Applications by status */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm lg:col-span-1">
            <h2 className="mb-4 text-sm font-semibold text-gray-700">Applications by Status</h2>
            <div className="space-y-2">
              {applicationsByStatus.map((s) => (
                <MiniBar
                  key={s.status}
                  label={s.status}
                  value={s.count}
                  max={maxAppStatus}
                  color="bg-indigo-500"
                />
              ))}
            </div>
          </div>

          {/* Candidate registrations trend */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm lg:col-span-1">
            <h2 className="mb-1 text-sm font-semibold text-gray-700">New Candidates — Last 30 Days</h2>
            {candidateTrend.length > 0 ? (
              <>
                <SparkLine data={candidateTrend} />
                <p className="text-xs text-gray-400 text-right">
                  {candidateTrend[candidateTrend.length - 1]?.day}
                </p>
              </>
            ) : (
              <p className="py-6 text-center text-sm text-gray-400">No registrations yet</p>
            )}
          </div>

          {/* AI recommendation breakdown */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm lg:col-span-1">
            <h2 className="mb-4 text-sm font-semibold text-gray-700">AI Recommendations</h2>
            {evaluationsByRecommendation.length > 0 ? (
              <div className="space-y-3">
                {evaluationsByRecommendation.map((r) => {
                  const total = evaluationsByRecommendation.reduce((s, x) => s + x.count, 0);
                  const pct   = total > 0 ? Math.round((r.count / total) * 100) : 0;
                  return (
                    <div key={r.rec}>
                      <div className="flex justify-between text-sm">
                        <span className="capitalize font-medium text-gray-700">{r.rec ?? "—"}</span>
                        <span className="text-gray-500">{r.count} ({pct}%)</span>
                      </div>
                      <div className="mt-1 h-2 w-full rounded-full bg-gray-100">
                        <div
                          className={`h-2 rounded-full ${REC_COLOR[r.rec ?? ""] ?? "bg-gray-400"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-gray-400">No evaluations yet</p>
            )}
          </div>
        </div>

        {/* Quick links */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            { label: "Manage Companies", href: "/admin/companies", desc: "View, suspend, edit companies" },
            { label: "Manage Users",     href: "/admin/users",     desc: "Change status and roles" },
            { label: "Audit Log",        href: "/admin/audit",     desc: "Browse all platform events" },
            { label: "Queue Health",     href: "/admin/queue",     desc: "Monitor job queues" },
            { label: "Platform Settings",href: "/admin/settings",  desc: "SMTP, Stripe, OAuth, BGV config" },
          ].map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm hover:border-indigo-300 hover:shadow-md transition-all"
            >
              <p className="font-semibold text-gray-800">{card.label}</p>
              <p className="mt-1 text-xs text-gray-500">{card.desc}</p>
            </Link>
          ))}
        </div>
      </div>
    </RoleGuard>
  );
}
