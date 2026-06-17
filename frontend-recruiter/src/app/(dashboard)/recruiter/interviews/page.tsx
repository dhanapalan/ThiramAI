"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";
import { ScheduleInterviewModal } from "@/components/schedule-interview-modal";
import { RescheduleModal } from "@/components/reschedule-modal";

interface PanelMember {
  id: string;
  interviewerId: string;
  name: string;
  email: string;
  role: string;
  isLead: boolean;
}

interface Interview {
  id: string;
  title: string;
  candidateName: string;
  candidateEmail: string;
  candidate_id: string;
  job_id: string;
  jobTitle: string;
  scheduled_at: string;
  status: string;
  duration: number;
  interview_type: string;
  panel: PanelMember[] | null;
  createdByName: string;
}

interface InterviewsResponse {
  interviews: Interview[];
  total: number;
  page: number;
  limit: number;
}

export default function InterviewsPage() {
  const [data, setData] = useState<InterviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduleTarget, setScheduleTarget] = useState<{ id: string; title: string; jobId?: string; candidateId?: string } | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<{ id: string; scheduledAt: string } | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (statusFilter) params.set("status", statusFilter);
      const res = await api.get<InterviewsResponse>(`/interviews?${params}`);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const interviews = data?.interviews ?? [];
  const upcoming = interviews.filter((i) => i.status === "scheduled").length;
  const completed = interviews.filter((i) => i.status === "completed").length;
  const inProgress = interviews.filter((i) => i.status === "in_progress").length;

  const cancelInterview = async (id: string) => {
    if (!confirm("Are you sure you want to cancel this interview?")) return;
    try {
      await api.patch(`/interviews/${id}/cancel`, { reason: "Cancelled by recruiter" });
      load();
    } catch { /* ignore */ }
  };

  const startInterview = async (interviewId: string) => {
    setStartingId(interviewId);
    try {
      const session = await api.get<{ id: string; status: string }>(`/sessions/interview/${interviewId}`);
      if (!session?.id) { alert("No session found for this interview."); return; }
      if (session.status === "in_progress") { load(); return; }
      await api.patch(`/sessions/${session.id}/start`, {});
      load();
    } catch (err: any) {
      alert(err?.message || "Failed to start interview. Please try again.");
    } finally {
      setStartingId(null);
    }
  };

  const statusColor: Record<string, string> = {
    pending: "bg-gray-100 text-gray-600",
    scheduled: "bg-blue-50 text-blue-700",
    in_progress: "bg-yellow-50 text-yellow-700",
    completed: "bg-green-50 text-green-700",
    cancelled: "bg-red-50 text-red-700",
    no_show: "bg-orange-50 text-orange-700",
  };

  const statusLabel: Record<string, string> = {
    no_show: "Candidate Not Available",
  };

  const typeIcon: Record<string, string> = {
    video: "🎥",
    phone: "📞",
    in_person: "🏢",
    technical: "💻",
    behavioral: "🗣️",
    ai: "🤖",
  };

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Interviews</h1>
        <button
          onClick={() => setShowSchedule(true)}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          + Schedule Interview
        </button>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard label="Total" value={data?.total ?? 0} />
        <StatCard label="Upcoming" value={upcoming} />
        <StatCard label="In Progress" value={inProgress} />
        <StatCard label="Completed" value={completed} />
      </div>

      {/* Filters */}
      <div className="mb-4 flex items-center gap-3">
        <select
          title="Filter by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="scheduled">Scheduled</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="no_show">Candidate Not Available</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : interviews.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-12 text-center">
          <p className="text-lg font-medium text-gray-400">No interviews found</p>
          <p className="mt-1 text-sm text-gray-400">Schedule your first interview to get started.</p>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Interview</th>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-4 py-3">Job</th>
                  <th className="px-4 py-3">Panel</th>
                  <th className="px-4 py-3">Scheduled</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {interviews.map((i) => (
                  <tr key={i.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium">{typeIcon[i.interview_type] || "📋"} {i.title}</div>
                      <div className="text-xs text-gray-400">{i.duration} min · {i.interview_type}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{i.candidateName}</div>
                      <div className="text-xs text-gray-400">{i.candidateEmail}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-500">{i.jobTitle}</td>
                    <td className="px-4 py-3">
                      {i.panel && i.panel.length > 0 ? (
                        <div className="space-y-0.5">
                          {i.panel.map((p) => (
                            <div key={p.interviewerId} className="text-xs">
                              {p.name} {p.isLead && <span className="text-blue-600">(Lead)</span>}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">No panel</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                      {i.scheduled_at ? new Date(i.scheduled_at).toLocaleString() : <span className="italic text-gray-400">Not scheduled</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[i.status] ?? ""}`}>
                        {statusLabel[i.status] ?? i.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {i.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget({ id: i.id, title: i.title, jobId: i.job_id, candidateId: i.candidate_id })}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Schedule
                          </button>
                        )}
                        {i.status === "scheduled" && (
                          <>
                            <button
                              onClick={() => startInterview(i.id)}
                              disabled={startingId === i.id}
                              className="rounded bg-green-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                            >
                              {startingId === i.id ? "Starting…" : "▶ Start"}
                            </button>
                            <button
                              onClick={() => setRescheduleTarget({ id: i.id, scheduledAt: i.scheduled_at })}
                              className="text-xs font-medium text-orange-600 hover:underline"
                            >
                              Reschedule
                            </button>
                            <button
                              onClick={() => cancelInterview(i.id)}
                              className="text-xs font-medium text-red-600 hover:underline"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        <a
                          href={`/recruiter/interviews/${i.id}`}
                          className="text-xs font-medium text-blue-600 hover:underline"
                        >
                          Details
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {data && data.total > data.limit && (
            <div className="mt-4 flex items-center justify-between">
              <button
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
                className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-gray-500">
                Page {page} of {Math.ceil(data.total / data.limit)}
              </span>
              <button
                disabled={page * data.limit >= data.total}
                onClick={() => setPage(page + 1)}
                className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      {/* Schedule new interview modal */}
      <ScheduleInterviewModal
        open={showSchedule}
        onClose={() => setShowSchedule(false)}
        onScheduled={load}
      />

      {/* Schedule existing pending interview modal */}
      {scheduleTarget && (
        <ScheduleInterviewModal
          open={true}
          onClose={() => setScheduleTarget(null)}
          onScheduled={() => { setScheduleTarget(null); load(); }}
          existingInterviewId={scheduleTarget.id}
          prefilledTitle={scheduleTarget.title}
          preselectedJobId={scheduleTarget.jobId}
          preselectedCandidateId={scheduleTarget.candidateId}
        />
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <RescheduleModal
          open={true}
          interviewId={rescheduleTarget.id}
          currentSchedule={rescheduleTarget.scheduledAt}
          onClose={() => setRescheduleTarget(null)}
          onRescheduled={load}
        />
      )}

    </RoleGuard>
  );
}
