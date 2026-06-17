"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { io, Socket } from "socket.io-client";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";
import { StatCard } from "@/components/stat-card";
import { useAuth } from "@/lib/auth";

const SOCKET_URL = process.env.NEXT_PUBLIC_INTERVIEW_WS_URL || "http://localhost:5001";

interface SessionRow {
  id: string;
  type: "coding" | "interview";
  test_title: string;
  candidate_name: string;
  candidate_email: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  total_score?: number | null;
  max_score?: number | null;
  roomId?: string; // for interviews
}

interface RiskData {
  session_id: string;
  risk_score: number;
  risk_status: string;
  event_counts: Record<string, number>;
  flags: { type: string; severity: string; timestamp: string }[];
}

const riskColor: Record<string, string> = {
  clean: "bg-green-50 text-green-700",
  suspicious: "bg-yellow-50 text-yellow-700",
  flagged: "bg-orange-50 text-orange-700",
  blocked: "bg-red-50 text-red-700",
};

export default function ProctoringPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [sessions, setSessions] = useState<(SessionRow & { risk?: RiskData })[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "flagged" | "blocked">("all");
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        // 1. Fetch Coding Sessions
        const tests = await api.get<any[]>("/coding/tests").catch(() => []);
        const codingSessions: SessionRow[] = [];
        for (const t of tests) {
          try {
            const detail = await api.get<{ sessions: any[] }>(`/coding/tests/${t.id}`);
            for (const s of detail.sessions) {
              codingSessions.push({
                id: s.id,
                type: "coding",
                test_title: t.title,
                candidate_name: s.candidate_name,
                candidate_email: s.candidate_email,
                status: s.status,
                started_at: s.started_at,
                finished_at: s.finished_at,
                total_score: s.total_score,
                max_score: s.max_score,
              });
            }
          } catch (e) { console.error("Error fetching coding sessions", e); }
        }

        // 2. Fetch Active Interview Sessions
        const interviewSessions: SessionRow[] = [];
        try {
          const activeInterviews = await api.get<any[]>("/sessions/active");
          for (const s of activeInterviews) {
            interviewSessions.push({
              id: s.id,
              type: "interview",
              test_title: s.title || `Interview - ${s.interview_type}`,
              candidate_name: s.candidateName,
              candidate_email: s.candidateEmail,
              status: s.status,
              started_at: s.start_time,
              finished_at: null,
              roomId: s.room_id,
            });
          }
        } catch (e) { console.error("Error fetching interview sessions", e); }

        const allSessions = [...codingSessions, ...interviewSessions];

        // 3. Fetch risk data for each session
        const withRisk = await Promise.all(
          allSessions.map(async (s) => {
            try {
              const risk = await api.get<RiskData>(
                `/proctoring/proctoring/status/${s.id}?session_type=${s.type}`
              );
              return { ...s, risk };
            } catch {
              return { ...s, risk: undefined };
            }
          })
        );

        setSessions(withRisk);
      } catch (err) {
        console.error("Proctoring load fail", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Real-time updates via Socket.io
  useEffect(() => {
    if (!user) return;

    const socketToken = localStorage.getItem("accessToken") || "";
    const socket = io(SOCKET_URL, {
      transports: ["websocket"],
      auth: { token: socketToken },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("join-proctoring-monitor");
    });

    socket.on("proctoring-flag", (flag: any) => {
      setSessions(prev => prev.map(s => {
        if (s.id === flag.sessionId) {
          const newRisk = s.risk ? { ...s.risk } : {
            session_id: s.id,
            risk_score: 0,
            risk_status: "clean",
            event_counts: {},
            flags: []
          };
          
          const eventType = flag.eventType;
          newRisk.event_counts[eventType] = (newRisk.event_counts[eventType] || 0) + 1;
          
          // Note: We don't recalculate the full risk score here to avoid drift from backend logic,
          // but we can update the status if the backend provides it in the flag.
          // For now, increasing counts is the primary visual feedback.
          return { ...s, risk: newRisk };
        }
        return s;
      }));
    });

    socket.on("coding-session-started", (data: any) => {
      setSessions(prev => [
        {
          id: data.sessionId,
          type: "coding",
          test_title: data.testTitle,
          candidate_name: data.candidateName,
          candidate_email: data.candidateEmail,
          status: "in_progress",
          started_at: data.startedAt,
          finished_at: null,
          risk: {
            session_id: data.sessionId,
            risk_score: 0,
            risk_status: "clean",
            event_counts: {},
            flags: []
          }
        },
        ...prev
      ]);
    });

    socket.on("interview-session-started", (data: any) => {
       // Only add if not already present
       setSessions(prev => {
         if (prev.find(s => s.id === data.sessionId)) return prev;
         return [
           {
             id: data.sessionId,
             type: "interview",
             test_title: data.title || "Interview",
             candidate_name: data.candidateName || "Candidate",
             candidate_email: data.candidateEmail || "",
             status: "in_progress",
             started_at: new Date().toISOString(),
             finished_at: null,
             roomId: data.roomId,
             risk: {
               session_id: data.sessionId,
               risk_score: 0,
               risk_status: "clean",
               event_counts: {},
               flags: []
             }
           },
           ...prev
         ];
       });
    });

    socket.on("session-status-update", (data: { sessionId: string; status: string }) => {
      setSessions(prev => prev.map(s => {
        if (s.id === data.sessionId) {
          return { ...s, status: data.status, finished_at: data.status === 'completed' || data.status === 'submitted' ? new Date().toISOString() : s.finished_at };
        }
        return s;
      }));
    });

    return () => {
      socket.disconnect();
    };
  }, [user]);

  const filtered = sessions.filter((s) => {
    if (filter === "all") return true;
    if (filter === "flagged")
      return s.risk && (s.risk.risk_status === "flagged" || s.risk.risk_status === "suspicious");
    if (filter === "blocked") return s.risk?.risk_status === "blocked";
    return true;
  });

  const flaggedCount = sessions.filter(
    (s) => s.risk && (s.risk.risk_status === "flagged" || s.risk.risk_status === "suspicious")
  ).length;
  const blockedCount = sessions.filter((s) => s.risk?.risk_status === "blocked").length;
  const cleanCount = sessions.filter(
    (s) => !s.risk || s.risk.risk_status === "clean"
  ).length;

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Proctoring Monitor</h1>
        <select
          aria-label="Filter sessions"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          <option value="all">All Sessions</option>
          <option value="flagged">Flagged/Suspicious</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard label="Total Sessions" value={sessions.length} />
        <StatCard label="Clean" value={cleanCount} />
        <StatCard label="Flagged" value={flaggedCount} />
        <StatCard label="Blocked" value={blockedCount} />
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-gray-400">No sessions to display.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Assessment/Interview</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Risk</th>
                <th className="px-4 py-3">Tab Switches</th>
                <th className="px-4 py-3">Copy/Paste</th>
                <th className="px-4 py-3">No Face</th>
                <th className="px-4 py-3">Multi Face</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((s) => {
                const ec = s.risk?.event_counts ?? {};
                return (
                  <tr
                    key={s.id}
                    className="cursor-pointer hover:bg-gray-50"
                    onClick={() => {
                      if (s.type === "interview") {
                        router.push(`/interview/room/${s.roomId}`);
                      } else {
                        router.push(`/recruiter/proctoring/${s.id}`);
                      }
                    }}
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                          s.type === "interview"
                            ? "bg-purple-100 text-purple-700"
                            : "bg-blue-100 text-blue-700"
                        }`}
                      >
                        {s.type}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-800">{s.candidate_name}</p>
                      <p className="text-xs text-gray-400">{s.candidate_email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-gray-600 truncate max-w-[200px]">{s.test_title}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            s.status === "in_progress" ? "animate-pulse bg-green-500" : "bg-gray-300"
                          }`}
                        ></span>
                        <span
                          className={`text-xs font-medium ${
                            s.status === "finished" || s.status === "completed"
                              ? "text-gray-500"
                              : s.status === "in_progress"
                              ? "text-green-700"
                              : "text-gray-600"
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {s.risk ? (
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${
                            riskColor[s.risk.risk_status] ?? "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {s.risk.risk_status.toUpperCase()} ({s.risk.risk_score})
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-gray-700">{ec["tab_switch"] || 0}</td>
                    <td className="px-4 py-3 text-center font-semibold text-gray-700">{ec["copy_paste"] || 0}</td>
                    <td className="px-4 py-3 text-center font-semibold text-gray-700">{ec["face_not_detected"] || 0}</td>
                    <td className="px-4 py-3 text-center font-semibold text-gray-700">{ec["multiple_faces"] || 0}</td>
                    <td className="px-4 py-3">
                      <button 
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (s.type === "interview" && s.status === "in_progress") {
                            router.push(`/interview/room/${s.roomId}`);
                          } else {
                            router.push(`/recruiter/proctoring/${s.id}?type=${s.type}`);
                          }
                        }}
                      >
                        {s.type === "interview" && s.status === "in_progress" ? "Join Live" : "View Report"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </RoleGuard>
  );
}
