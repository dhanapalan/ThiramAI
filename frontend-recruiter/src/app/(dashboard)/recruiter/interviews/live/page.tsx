"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { RoleGuard } from "@/components/role-guard";
import { InterviewTile, type ActiveSession } from "@/components/interview-tile";
import { InterviewFullView } from "@/components/interview-fullview";

interface TodaySession {
  id: string;
  interview_id: string;
  room_id: string;
  status: string;
  start_time: string | null;
  title: string;
  scheduled_at: string;
  duration: number;
  interview_type: string;
  candidateName: string;
  jobTitle: string;
  participantCount: number;
}

export default function LiveInterviewsPage() {
  const { user } = useAuth();
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);
  const [todaySessions, setTodaySessions] = useState<TodaySession[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedSession, setExpandedSession] = useState<ActiveSession | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [active, today] = await Promise.all([
        api.get<ActiveSession[]>("/sessions/active"),
        api.get<TodaySession[]>("/sessions/today"),
      ]);
      setActiveSessions(active);
      setTodaySessions(today.filter((s) => s.status === "scheduled"));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-refresh every 10 seconds
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadData]);

  const startInterview = async (interviewId: string, sessionId: string) => {
    setStartingId(sessionId);
    try {
      await api.patch(`/sessions/${sessionId}/start`, {});
      loadData();
    } catch (err: any) {
      alert(err?.message || "Failed to start interview.");
    } finally {
      setStartingId(null);
    }
  };

  const displayName = user
    ? `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email
    : "Observer";

  // If a session is expanded, show the full view overlay
  if (expandedSession) {
    return (
      <InterviewFullView
        session={expandedSession}
        userId={user?.id || ""}
        displayName={displayName}
        onClose={() => setExpandedSession(null)}
      />
    );
  }

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "engineer", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Live Interviews</h1>
          <p className="mt-1 text-sm text-gray-500">
            Monitor all ongoing interviews in real-time. Double-click any tile to view full details.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="rounded border-gray-300"
            />
            Auto-refresh
          </label>
          <button
            onClick={loadData}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <p className="text-sm text-gray-500">Loading interviews…</p>
        </div>
      ) : (
        <>
          {/* Active interviews section */}
          <section className="mb-8">
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-3 w-3 items-center justify-center">
                <span className="absolute h-3 w-3 animate-ping rounded-full bg-green-400 opacity-75" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-green-500" />
              </span>
              <h2 className="text-lg font-semibold text-gray-900">
                In Progress ({activeSessions.length})
              </h2>
            </div>

            {activeSessions.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/50 p-12 text-center">
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
                  <span className="text-2xl">📹</span>
                </div>
                <p className="text-base font-medium text-gray-400">No interviews in progress</p>
                <p className="mt-1 text-sm text-gray-400">
                  Active interviews will appear here with live video previews.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {activeSessions.map((session) => (
                  <InterviewTile
                    key={session.id}
                    session={session}
                    userId={user?.id || ""}
                    displayName={displayName}
                    isSelected={false}
                    onDoubleClick={() => setExpandedSession(session)}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Upcoming today section */}
          <section>
            <h2 className="mb-4 text-lg font-semibold text-gray-900">
              Upcoming Today ({todaySessions.length})
            </h2>

            {todaySessions.length === 0 ? (
              <p className="text-sm text-gray-400">No upcoming interviews scheduled for today.</p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-3">Interview</th>
                      <th className="px-4 py-3">Candidate</th>
                      <th className="px-4 py-3">Position</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Scheduled</th>
                      <th className="px-4 py-3">Duration</th>
                      <th className="px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {todaySessions.map((s) => {
                      const isPast = new Date(s.scheduled_at) <= new Date();
                      return (
                        <tr key={s.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-medium text-gray-900">{s.title}</td>
                          <td className="px-4 py-3 text-gray-600">{s.candidateName}</td>
                          <td className="px-4 py-3 text-gray-500">{s.jobTitle}</td>
                          <td className="px-4 py-3 text-gray-500">{s.interview_type}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-gray-500">
                            {new Date(s.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {isPast && <span className="ml-1 text-xs text-amber-500">(due)</span>}
                          </td>
                          <td className="px-4 py-3 text-gray-500">{s.duration} min</td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => startInterview(s.interview_id, s.id)}
                              disabled={startingId === s.id}
                              className="rounded bg-green-600 px-3 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                            >
                              {startingId === s.id ? "Starting…" : "▶ Start"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </RoleGuard>
  );
}
