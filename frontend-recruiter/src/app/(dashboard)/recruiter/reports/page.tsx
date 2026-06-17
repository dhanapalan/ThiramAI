"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// ─── Types ────────────────────────────────────────────────────────────────────

interface FunnelStage {
  stage: string;
  count: number;
  conversionFromPrev: number;
  conversionFromTop: number;
}
interface FunnelData { total: number; funnel: FunnelStage[] }

interface TimeToHireOverall {
  avgDays: number; medianDays: number; minDays: number; maxDays: number; totalHires: number;
}
interface TrendPoint { month: string; avgDays: number; hires: number }
interface JobTTH { jobId: string; jobTitle: string; avgDays: number; hires: number }
interface TimeToHireData { overall: TimeToHireOverall; byJob: JobTTH[]; trend: TrendPoint[] }

interface SourceRow { source: string; applications: number; hires: number; hireRate: number }
interface SourceData { sources: SourceRow[] }

interface Scorecard {
  interviewerId: string; name: string; email: string;
  interviewsConducted: number; avgTechnical: number; avgCommunication: number;
  avgProblemSolving: number; avgOverall: number; recommendCount: number; rejectCount: number;
}
interface ScorecardData { scorecards: Scorecard[] }

interface Overview {
  openJobs: number; totalApplications: number; totalHires: number;
  avgTimeToHire: number; activeInterviews: number; pendingOffers: number;
}

// ─── Small helpers ────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, color = "text-gray-900" }: {
  label: string; value: string | number; sub?: string; color?: string;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm text-center">
      <p className={`text-3xl font-bold ${color}`}>{value}</p>
      <p className="text-sm text-gray-600 mt-1 font-medium">{label}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-base font-semibold text-gray-800 mb-4">{children}</h2>;
}

function ScoreBar({ value, max = 10 }: { value: number; max?: number }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  const color = pct >= 70 ? "bg-green-500" : pct >= 50 ? "bg-yellow-400" : "bg-red-400";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 rounded-full bg-gray-100">
        <div className={`h-2 rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-gray-500 w-6 text-right">{value || "—"}</span>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ReportsPage() {
  const { hasPermission } = useAuth();
  const canExport = hasPermission("export_reports");

  const [tab, setTab] = useState<"funnel" | "tth" | "source" | "scorecards">("funnel");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [funnel, setFunnel] = useState<FunnelData | null>(null);
  const [tth, setTth] = useState<TimeToHireData | null>(null);
  const [source, setSource] = useState<SourceData | null>(null);
  const [scorecards, setScorecards] = useState<ScorecardData | null>(null);

  // Build date query params
  const dateParams = useCallback(() => {
    const p = new URLSearchParams();
    if (dateFrom) p.set("from", dateFrom);
    if (dateTo)   p.set("to", dateTo);
    return p.toString();
  }, [dateFrom, dateTo]);

  // Load overview KPIs once
  useEffect(() => {
    api.get<Overview>("/analytics/overview").then(setOverview).catch(() => {});
  }, []);

  // Load tab data when tab or date changes
  const loadTabData = useCallback(async () => {
    setLoading(true);
    const q = dateParams();
    const qs = q ? `?${q}` : "";
    try {
      if (tab === "funnel") {
        const d = await api.get<FunnelData>(`/analytics/funnel${qs}`);
        setFunnel(d);
      } else if (tab === "tth") {
        const d = await api.get<TimeToHireData>(`/analytics/time-to-hire${qs}`);
        setTth(d);
      } else if (tab === "source") {
        const d = await api.get<SourceData>(`/analytics/source-of-hire${qs}`);
        setSource(d);
      } else {
        const d = await api.get<ScorecardData>(`/analytics/scorecards${qs}`);
        setScorecards(d);
      }
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }, [tab, dateParams]);

  useEffect(() => { loadTabData(); }, [loadTabData]);

  const handleExport = (format: "csv" | "pdf") => {
    const reportMap = { funnel: "funnel", tth: "time-to-hire", source: "source-of-hire", scorecards: "scorecards" };
    const base = process.env.NEXT_PUBLIC_API_URL || "/api";
    window.open(`${base}/analytics/export/${format}?report=${reportMap[tab]}`, "_blank");
  };

  const TABS = [
    { key: "funnel" as const,     label: "Funnel" },
    { key: "tth" as const,        label: "Time-to-Hire" },
    { key: "source" as const,     label: "Source of Hire" },
    { key: "scorecards" as const, label: "Scorecards" },
  ];

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Analytics & Reports</h1>
          <p className="text-sm text-gray-500 mt-0.5">Hiring performance insights</p>
        </div>
        {canExport && (
          <div className="flex gap-2">
            <button type="button" onClick={() => handleExport("csv")}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50">
              Export CSV
            </button>
            <button type="button" onClick={() => handleExport("pdf")}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              Export PDF
            </button>
          </div>
        )}
      </div>

      {/* Overview KPIs */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Open Jobs"        value={overview?.openJobs ?? "—"}           color="text-blue-600" />
        <StatCard label="Applications"     value={overview?.totalApplications ?? "—"}   color="text-gray-900" />
        <StatCard label="Total Hires"      value={overview?.totalHires ?? "—"}          color="text-green-600" />
        <StatCard label="Avg Time to Hire" value={overview?.avgTimeToHire ? `${overview.avgTimeToHire}d` : "—"} color="text-indigo-600" />
        <StatCard label="Active Interviews" value={overview?.activeInterviews ?? "—"}   color="text-purple-600" />
        <StatCard label="Pending Offers"   value={overview?.pendingOffers ?? "—"}       color="text-yellow-600" />
      </div>

      {/* Date filter */}
      <div className="flex items-center gap-3">
        <label htmlFor="date-from" className="text-xs font-medium text-gray-500">From</label>
        <input id="date-from" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
          title="Filter from date" aria-label="Filter from date"
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
        <label htmlFor="date-to" className="text-xs font-medium text-gray-500">To</label>
        <input id="date-to" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
          title="Filter to date" aria-label="Filter to date"
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
        {(dateFrom || dateTo) && (
          <button type="button" onClick={() => { setDateFrom(""); setDateTo(""); }}
            className="text-xs text-gray-400 hover:text-gray-600">Clear</button>
        )}
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-6">
          {TABS.map(t => (
            <button key={t.key} type="button"
              onClick={() => setTab(t.key)}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
                tab === t.key
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}>
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab content */}
      {loading ? (
        <div className="flex h-40 items-center justify-center text-gray-400">Loading…</div>
      ) : (
        <>
          {/* ── Funnel ── */}
          {tab === "funnel" && funnel && (
            <div className="space-y-4">
              <SectionTitle>Application Funnel ({funnel.total.toLocaleString()} total)</SectionTitle>
              <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
                {funnel.funnel.length === 0 ? (
                  <p className="text-center text-gray-400 text-sm">No application data yet.</p>
                ) : (
                  <div className="space-y-3">
                    {funnel.funnel.map(stage => {
                      const barPct = funnel.total > 0 ? (stage.count / funnel.total) * 100 : 0;
                      return (
                        <div key={stage.stage}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-medium capitalize text-gray-700">{stage.stage}</span>
                            <div className="flex items-center gap-4 text-xs text-gray-500">
                              <span>{stage.count.toLocaleString()} candidates</span>
                              <span className="text-indigo-600 font-medium">{stage.conversionFromTop}% of total</span>
                              {stage.conversionFromPrev < 100 && (
                                <span className="text-gray-400">{stage.conversionFromPrev}% from prev</span>
                              )}
                            </div>
                          </div>
                          <div className="h-7 rounded-lg bg-gray-100 overflow-hidden">
                            <div
                              className="h-7 rounded-lg bg-indigo-500 flex items-center px-2 transition-all"
                              style={{ width: `${Math.max(barPct, 1)}%` }}
                            >
                              {barPct > 8 && (
                                <span className="text-xs text-white font-medium">{stage.count}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Time-to-Hire ── */}
          {tab === "tth" && tth && (
            <div className="space-y-6">
              <SectionTitle>Time-to-Hire</SectionTitle>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <StatCard label="Avg Days"    value={tth.overall.avgDays || "—"}    color="text-indigo-600" />
                <StatCard label="Median Days" value={tth.overall.medianDays || "—"} color="text-gray-900" />
                <StatCard label="Fastest"     value={tth.overall.minDays || "—"}    color="text-green-600" sub="days" />
                <StatCard label="Slowest"     value={tth.overall.maxDays || "—"}    color="text-red-500" sub="days" />
              </div>

              {/* Monthly trend */}
              {tth.trend.length > 0 && (
                <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-700 mb-4">Monthly Trend</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b border-gray-100">
                        <tr>
                          {["Month", "Avg Days", "Hires"].map(h => (
                            <th key={h} className="pb-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {tth.trend.map(t => (
                          <tr key={t.month} className="hover:bg-gray-50">
                            <td className="py-2 text-gray-700">{t.month}</td>
                            <td className="py-2 font-medium text-indigo-600">{t.avgDays} days</td>
                            <td className="py-2 text-gray-500">{t.hires}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Per-job breakdown */}
              {tth.byJob.length > 0 && (
                <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-700 mb-4">By Job</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b border-gray-100">
                        <tr>
                          {["Job Title", "Avg Days", "Hires"].map(h => (
                            <th key={h} className="pb-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {tth.byJob.map(j => (
                          <tr key={j.jobId} className="hover:bg-gray-50">
                            <td className="py-2 text-gray-700">{j.jobTitle}</td>
                            <td className="py-2 font-medium text-indigo-600">{j.avgDays} days</td>
                            <td className="py-2 text-gray-500">{j.hires}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tth.overall.totalHires === 0 && (
                <p className="text-center text-gray-400 text-sm">No hires recorded yet.</p>
              )}
            </div>
          )}

          {/* ── Source of Hire ── */}
          {tab === "source" && source && (
            <div className="space-y-4">
              <SectionTitle>Source of Hire</SectionTitle>
              {source.sources.length === 0 ? (
                <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-400">
                  No source data available yet. Set the <code className="bg-gray-100 px-1 rounded">source</code> field when creating applications.
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="border-b border-gray-200 bg-gray-50">
                      <tr>
                        {["Source", "Applications", "Hires", "Hire Rate", ""].map(h => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {source.sources.map(s => {
                        const maxApps = Math.max(...source.sources.map(x => x.applications));
                        const barPct = maxApps > 0 ? (s.applications / maxApps) * 100 : 0;
                        return (
                          <tr key={s.source} className="hover:bg-gray-50">
                            <td className="px-4 py-3 font-medium capitalize text-gray-800">{s.source}</td>
                            <td className="px-4 py-3 text-gray-600">{s.applications.toLocaleString()}</td>
                            <td className="px-4 py-3 text-green-600 font-medium">{s.hires}</td>
                            <td className="px-4 py-3 text-gray-600">{s.hireRate}%</td>
                            <td className="px-4 py-3 w-32">
                              <div className="h-2 rounded-full bg-gray-100">
                                <div className="h-2 rounded-full bg-indigo-400" style={{ width: `${barPct}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ── Scorecards ── */}
          {tab === "scorecards" && scorecards && (
            <div className="space-y-4">
              <SectionTitle>Interviewer Scorecards</SectionTitle>
              {scorecards.scorecards.length === 0 ? (
                <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-400">
                  No interview feedback recorded yet.
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="border-b border-gray-200 bg-gray-50">
                      <tr>
                        {["Interviewer", "Conducted", "Technical", "Communication", "Problem Solving", "Overall", "Rec / Rej"].map(h => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {scorecards.scorecards.map(sc => (
                        <tr key={sc.interviewerId} className="hover:bg-gray-50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-gray-900">{sc.name}</p>
                            <p className="text-xs text-gray-400">{sc.email}</p>
                          </td>
                          <td className="px-4 py-3 text-center font-semibold text-gray-700">{sc.interviewsConducted}</td>
                          <td className="px-4 py-3 w-28"><ScoreBar value={sc.avgTechnical} /></td>
                          <td className="px-4 py-3 w-28"><ScoreBar value={sc.avgCommunication} /></td>
                          <td className="px-4 py-3 w-28"><ScoreBar value={sc.avgProblemSolving} /></td>
                          <td className="px-4 py-3">
                            <span className={`text-sm font-bold ${sc.avgOverall >= 7 ? "text-green-600" : sc.avgOverall >= 5 ? "text-yellow-500" : "text-red-500"}`}>
                              {sc.avgOverall || "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <span className="text-green-600 font-medium">{sc.recommendCount}✓</span>
                            {" / "}
                            <span className="text-red-500 font-medium">{sc.rejectCount}✗</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
