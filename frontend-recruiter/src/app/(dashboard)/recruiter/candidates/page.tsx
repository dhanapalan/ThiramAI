"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Job {
  id: string;
  title: string;
  status: string;
}

interface CandidateRanking {
  candidate_id: string;
  candidate_name: string;
  email: string;
  final_score: number;
  resume_score: number;
  interview_score: number;
  recommendation: string;
  recommendation_label: string;
  override_recommendation: string | null;
  effective_recommendation: string;
  suggested_next_step: string | null;
  rank: number;
  evaluated_at: string;
}

interface BasicCandidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  appliedJob: string | null;
  appliedAt: string;
  invitationStatus?: string;
}

type SortKey =
  | "rank"
  | "candidate_name"
  | "email"
  | "resume_score"
  | "interview_score"
  | "final_score"
  | "name"
  | "appliedJob"
  | "status"
  | "appliedAt";

type SortDir = "asc" | "desc";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 70) return "text-green-700 bg-green-50 border-green-200";
  if (score >= 55) return "text-amber-700 bg-amber-50 border-amber-200";
  return "text-red-700 bg-red-50 border-red-200";
}

// Maps 0-100 score to a Tailwind w-* class in 5-point increments.
// Tailwind needs full class names present at build time, so we use a clamp + lookup.
const W_CLASSES: Record<number, string> = {
  0: "w-0", 5: "w-[5%]", 10: "w-[10%]", 15: "w-[15%]", 20: "w-1/5",
  25: "w-1/4", 30: "w-[30%]", 35: "w-[35%]", 40: "w-2/5", 45: "w-[45%]",
  50: "w-1/2", 55: "w-[55%]", 60: "w-3/5", 65: "w-[65%]", 70: "w-[70%]",
  75: "w-3/4", 80: "w-4/5", 85: "w-[85%]", 90: "w-[90%]", 95: "w-[95%]",
  100: "w-full",
};

function scoreWidth(value: number): string {
  const clamped = Math.min(100, Math.max(0, Math.round(value / 5) * 5));
  return W_CLASSES[clamped] ?? "w-0";
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const color =
    value >= 70 ? "bg-green-500" : value >= 55 ? "bg-amber-400" : "bg-red-500";
  return (
    <div>
      <div className="flex justify-between text-xs text-gray-500 mb-1">
        <span>{label}</span>
        <span>{value}/100</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-gray-100">
        <div className={`h-1.5 rounded-full ${color} ${scoreWidth(value)}`} />
      </div>
    </div>
  );
}

const recConfig: Record<
  string,
  { label: string; color: string; icon: string }
> = {
  hire: {
    label: "Hire",
    color: "bg-green-100 text-green-800 border-green-300",
    icon: "🟢",
  },
  strong_hire: {
    label: "Strong Hire",
    color: "bg-green-100 text-green-800 border-green-300",
    icon: "🟢",
  },
  hold: {
    label: "Hold",
    color: "bg-amber-100 text-amber-800 border-amber-300",
    icon: "🟡",
  },
  reject: {
    label: "Reject",
    color: "bg-red-100 text-red-800 border-red-300",
    icon: "🔴",
  },
};

function RecBadge({ rec }: { rec: string }) {
  const cfg = recConfig[rec?.toLowerCase()] ?? {
    label: rec ?? "—",
    color: "bg-gray-100 text-gray-700 border-gray-200",
    icon: "⬜",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${cfg.color}`}
    >
      {cfg.icon} {cfg.label}
    </span>
  );
}

function ScorePill({ value }: { value: number }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${scoreColor(value)}`}
    >
      {value}
    </span>
  );
}

function SortIcon({
  active,
  dir,
}: {
  active: boolean;
  dir: SortDir;
}) {
  if (!active)
    return <span className="ml-1 text-gray-300 text-xs">⇅</span>;
  return (
    <span className="ml-1 text-xs text-indigo-500">
      {dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

const statusColors: Record<string, string> = {
  new: "bg-blue-50 text-blue-700",
  screening: "bg-yellow-50 text-yellow-700",
  interviewing: "bg-purple-50 text-purple-700",
  offered: "bg-green-50 text-green-700",
  hired: "bg-green-100 text-green-800",
  rejected: "bg-red-50 text-red-700",
};

const invitationStatusColors: Record<string, string> = {
  pending: "bg-gray-100 text-gray-600",
  sent: "bg-blue-100 text-blue-700",
  completed: "bg-green-100 text-green-700",
  expired: "bg-red-100 text-red-700",
};

function InviteButton({ 
  candidateId, 
  jobId, 
  onSuccess 
}: { 
  candidateId: string; 
  jobId?: string; 
  onSuccess: () => void 
}) {
  const [loading, setLoading] = useState(false);

  const handleInvite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!jobId) return;
    setLoading(true);
    try {
      await api.post(`/candidates/${candidateId}/jobs/${jobId}/invite-ai`, {});
      onSuccess();
    } catch (err) {
      console.error("Failed to invite candidate", err);
    } finally {
      setLoading(false);
    }
  };

  if (!jobId) return null;

  return (
    <button
      onClick={handleInvite}
      disabled={loading}
      className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
    >
      {loading ? "Inviting..." : "Invite to AI"}
    </button>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CandidatesPage() {
  const router = useRouter();

  // Jobs
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [selectedJobId, setSelectedJobId] = useState<string>("");

  // Ranked candidates (job selected)
  const [rankings, setRankings] = useState<CandidateRanking[]>([]);
  const [rankingsLoading, setRankingsLoading] = useState(false);

  // Basic candidates (no job)
  const [basicCandidates, setBasicCandidates] = useState<BasicCandidate[]>([]);
  const [basicLoading, setBasicLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [recFilter, setRecFilter] = useState<string>("all");
  const [minScore, setMinScore] = useState(0);

  // Sort
  const [sortKey, setSortKey] = useState<SortKey>("final_score");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // ── Load jobs
  useEffect(() => {
    api
      .get<Job[]>("/jobs")
      .then(setJobs)
      .catch(() => {})
      .finally(() => setJobsLoading(false));
  }, []);

  const fetchBasicCandidates = () => {
    setBasicLoading(true);
    api
      .get<BasicCandidate[]>("/candidates")
      .then(setBasicCandidates)
      .catch(() => {})
      .finally(() => setBasicLoading(false));
  };

  // ── Load basic candidates (always)
  useEffect(() => {
    fetchBasicCandidates();
  }, []);

  // ── Load rankings when job changes
  useEffect(() => {
    if (!selectedJobId) {
      setRankings([]);
      return;
    }
    setRankingsLoading(true);
    api
      .get<{ rankings: CandidateRanking[] }>(
        `/evaluation/job/${selectedJobId}/rankings`
      )
      .then((res) => setRankings(res.rankings ?? []))
      .catch(() => setRankings([]))
      .finally(() => setRankingsLoading(false));
  }, [selectedJobId]);

  // ── Reset filters when switching modes
  useEffect(() => {
    setSearch("");
    setRecFilter("all");
    setMinScore(0);
    if (selectedJobId) {
      setSortKey("final_score");
      setSortDir("desc");
    } else {
      setSortKey("name");
      setSortDir("asc");
    }
  }, [selectedJobId]);

  // ── Sort helper
  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "final_score" || key === "rank" ? "desc" : "asc");
    }
  }

  // ── Derived: filtered + sorted rankings
  const filteredRankings = useMemo(() => {
    let list = [...rankings];

    // text search
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (r) =>
          r.candidate_name.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q)
      );
    }

    // recommendation filter
    if (recFilter !== "all") {
      list = list.filter(
        (r) => r.effective_recommendation?.toLowerCase() === recFilter
      );
    }

    // min score
    if (minScore > 0) {
      list = list.filter((r) => r.final_score >= minScore);
    }

    // sort
    list.sort((a, b) => {
      let av: number | string = 0;
      let bv: number | string = 0;
      if (sortKey === "rank") { av = a.rank; bv = b.rank; }
      else if (sortKey === "candidate_name") { av = a.candidate_name; bv = b.candidate_name; }
      else if (sortKey === "email") { av = a.email; bv = b.email; }
      else if (sortKey === "resume_score") { av = a.resume_score; bv = b.resume_score; }
      else if (sortKey === "interview_score") { av = a.interview_score; bv = b.interview_score; }
      else if (sortKey === "final_score") { av = a.final_score; bv = b.final_score; }

      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc"
          ? av.localeCompare(bv)
          : bv.localeCompare(av);
      }
      return sortDir === "asc"
        ? (av as number) - (bv as number)
        : (bv as number) - (av as number);
    });

    return list;
  }, [rankings, search, recFilter, minScore, sortKey, sortDir]);

  // ── Derived: filtered + sorted basic candidates
  const filteredBasic = useMemo(() => {
    let list = [...basicCandidates];

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (c) =>
          `${c.firstName} ${c.lastName}`.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (sortKey === "name") {
        const an = `${a.firstName} ${a.lastName}`;
        const bn = `${b.firstName} ${b.lastName}`;
        return sortDir === "asc" ? an.localeCompare(bn) : bn.localeCompare(an);
      }
      if (sortKey === "email") {
        return sortDir === "asc"
          ? a.email.localeCompare(b.email)
          : b.email.localeCompare(a.email);
      }
      if (sortKey === "appliedJob") {
        return sortDir === "asc"
          ? (a.appliedJob ?? "").localeCompare(b.appliedJob ?? "")
          : (b.appliedJob ?? "").localeCompare(a.appliedJob ?? "");
      }
      if (sortKey === "status") {
        return sortDir === "asc"
          ? a.status.localeCompare(b.status)
          : b.status.localeCompare(a.status);
      }
      if (sortKey === "appliedAt") {
        return sortDir === "asc"
          ? new Date(a.appliedAt).getTime() - new Date(b.appliedAt).getTime()
          : new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime();
      }
      return 0;
    });

    return list;
  }, [basicCandidates, search, sortKey, sortDir]);

  // ── Stat counts
  const hireCount = rankings.filter(
    (r) => r.effective_recommendation?.toLowerCase() === "hire" || r.effective_recommendation?.toLowerCase() === "strong_hire"
  ).length;
  const holdCount = rankings.filter(
    (r) => r.effective_recommendation?.toLowerCase() === "hold"
  ).length;
  const rejectCount = rankings.filter(
    (r) => r.effective_recommendation?.toLowerCase() === "reject"
  ).length;

  const screeningCount = basicCandidates.filter(
    (c) => c.status === "screening"
  ).length;
  const interviewingCount = basicCandidates.filter(
    (c) => c.status === "interviewing"
  ).length;

  const isLoading = selectedJobId ? rankingsLoading : basicLoading;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="space-y-6">
        {/* ── Page Header */}
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-gray-900">Candidates</h1>
        </div>

        {/* ── Job Selector */}
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <label
            htmlFor="job-select"
            className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2"
          >
            View AI Rankings for Job
          </label>
          <div className="flex items-center gap-3">
            <select
              id="job-select"
              aria-label="Select job to view AI rankings"
              className="flex-1 max-w-sm rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none"
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              disabled={jobsLoading}
            >
              <option value="">— All Candidates (no job selected) —</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
            {selectedJobId && (
              <button
                type="button"
                onClick={() => setSelectedJobId("")}
                className="text-xs text-gray-500 hover:text-gray-700 underline"
              >
                Clear
              </button>
            )}
          </div>
          {selectedJobId && (
            <p className="mt-2 text-xs text-indigo-600 font-medium">
              Showing AI-ranked candidates for selected job
            </p>
          )}
        </div>

        {/* ── Stat Cards */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {selectedJobId ? (
            <>
              <StatCard label="Total" value={rankings.length} color="indigo" />
              <StatCard label="Hire" value={hireCount} color="green" />
              <StatCard label="Hold" value={holdCount} color="amber" />
              <StatCard label="Reject" value={rejectCount} color="red" />
            </>
          ) : (
            <>
              <StatCard label="Total Candidates" value={basicCandidates.length} color="indigo" />
              <StatCard label="Screening" value={screeningCount} color="amber" />
              <StatCard label="Interviewing" value={interviewingCount} color="purple" />
              <StatCard
                label="Offered"
                value={basicCandidates.filter((c) => c.status === "offered").length}
                color="green"
              />
            </>
          )}
        </div>

        {/* ── Filters */}
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-wrap items-end gap-4">
            {/* Text search */}
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Search by name or email
              </label>
              <input
                type="text"
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Recommendation filter (ranked mode only) */}
            {selectedJobId && (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Recommendation
                </label>
                <div className="flex gap-1">
                  {["all", "hire", "hold", "reject"].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRecFilter(r)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        recFilter === r
                          ? r === "all"
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : r === "hire"
                            ? "bg-green-600 text-white border-green-600"
                            : r === "hold"
                            ? "bg-amber-500 text-white border-amber-500"
                            : "bg-red-600 text-white border-red-600"
                          : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                      }`}
                    >
                      {r === "all"
                        ? "All"
                        : r === "hire"
                        ? "🟢 Hire"
                        : r === "hold"
                        ? "🟡 Hold"
                        : "🔴 Reject"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Min score slider (ranked mode only) */}
            {selectedJobId && (
              <div className="min-w-[180px]">
                <label
                  htmlFor="min-score-slider"
                  className="block text-xs font-medium text-gray-500 mb-1"
                >
                  Min Score:{" "}
                  <span className="text-indigo-600 font-semibold">{minScore}</span>
                </label>
                <input
                  id="min-score-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={minScore}
                  title={`Minimum score: ${minScore}`}
                  aria-label="Minimum score filter"
                  onChange={(e) => setMinScore(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
            )}
          </div>
        </div>

        {/* ── Table */}
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-sm text-gray-500">
            <div className="flex items-center gap-2">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
              Loading…
            </div>
          </div>
        ) : selectedJobId ? (
          /* ── Ranked Table */
          filteredRankings.length === 0 ? (
            <div className="rounded-xl border border-gray-200 bg-white p-10 text-center">
              <p className="text-sm text-gray-400">
                No candidates match the current filters.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase text-gray-500">
                  <tr>
                    <ThSort
                      label="Rank"
                      sortKey="rank"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Name"
                      sortKey="candidate_name"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Email"
                      sortKey="email"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Resume"
                      sortKey="resume_score"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Interview"
                      sortKey="interview_score"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Final Score"
                      sortKey="final_score"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <th className="px-4 py-3">Recommendation</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredRankings.map((r) => (
                    <tr
                      key={r.candidate_id}
                      className="hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-4 py-3 text-gray-500 font-mono text-xs">
                        #{r.rank}
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {r.candidate_name}
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">
                        {r.email}
                      </td>
                      <td className="px-4 py-3">
                        <ScorePill value={r.resume_score} />
                      </td>
                      <td className="px-4 py-3">
                        <ScorePill value={r.interview_score} />
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-3 py-0.5 text-xs font-bold ${scoreColor(
                            r.final_score
                          )}`}
                        >
                          {r.final_score}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <RecBadge rec={r.effective_recommendation} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              router.push(
                                `/recruiter/candidates/${r.candidate_id}/${selectedJobId}/evaluation`
                              )
                            }
                            className="text-xs font-medium text-indigo-600 hover:underline"
                          >
                            View Evaluation →
                          </button>
                          <span className="text-gray-300">|</span>
                          <button
                            type="button"
                            onClick={() =>
                              router.push(
                                `/recruiter/candidates/${r.candidate_id}`
                              )
                            }
                            className="text-xs font-medium text-gray-500 hover:underline"
                          >
                            Profile
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          /* ── Basic Table */
          filteredBasic.length === 0 ? (
            <div className="rounded-xl border border-gray-200 bg-white p-10 text-center">
              <p className="text-sm text-gray-400">No candidates found.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase text-gray-500">
                  <tr>
                    <ThSort
                      label="Name"
                      sortKey="name"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Email"
                      sortKey="email"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Applied For"
                      sortKey="appliedJob"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Status"
                      sortKey="status"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <ThSort
                      label="Applied"
                      sortKey="appliedAt"
                      active={sortKey}
                      dir={sortDir}
                      onSort={handleSort}
                    />
                    <th className="px-4 py-3">Invite Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredBasic.map((c) => (
                    <tr
                      key={c.id}
                      className="cursor-pointer hover:bg-gray-50 transition-colors"
                      onClick={() =>
                        router.push(`/recruiter/candidates/${c.id}`)
                      }
                    >
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {c.firstName} {c.lastName}
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">
                        {c.email}
                      </td>
                      <td className="px-4 py-3 text-gray-500">
                        {c.appliedJob ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            statusColors[c.status] ?? "bg-gray-50 text-gray-700"
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-500 text-xs">
                        {new Date(c.appliedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        {c.invitationStatus ? (
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${invitationStatusColors[c.invitationStatus] || "bg-gray-100 text-gray-600"}`}>
                            {c.invitationStatus}
                          </span>
                        ) : (
                          <span className="text-gray-400 text-xs italic">Not invited</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="text-xs font-medium text-blue-600 hover:underline">
                            View Profile →
                          </span>
                          {c.status === 'screening' && !c.invitationStatus && (
                            <InviteButton 
                              candidateId={c.id} 
                              jobId={basicCandidates.find(bc => bc.id === c.id)?.appliedJob ? jobs.find(j => j.title === c.appliedJob)?.id : undefined} 
                              onSuccess={fetchBasicCandidates} 
                            />
                          )}
                          {c.invitationStatus === 'sent' && (
                            <InviteButton 
                              candidateId={c.id} 
                              jobId={jobs.find(j => j.title === c.appliedJob)?.id} 
                              onSuccess={fetchBasicCandidates} 
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </RoleGuard>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ThSort({
  label,
  sortKey,
  active,
  dir,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  dir: SortDir;
  onSort: (k: SortKey) => void;
}) {
  return (
    <th
      className="cursor-pointer select-none px-4 py-3 hover:text-gray-700"
      onClick={() => onSort(sortKey)}
    >
      {label}
      <SortIcon active={active === sortKey} dir={dir} />
    </th>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  const colorMap: Record<string, string> = {
    indigo: "text-indigo-600",
    green: "text-green-600",
    amber: "text-amber-600",
    red: "text-red-600",
    purple: "text-purple-600",
  };
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${colorMap[color] ?? "text-gray-900"}`}>
        {value}
      </p>
    </div>
  );
}
