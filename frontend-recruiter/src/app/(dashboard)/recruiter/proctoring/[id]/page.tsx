"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { RoleGuard } from "@/components/role-guard";

interface TimelineEvent {
  id: string;
  event_type: string;
  event_data: Record<string, unknown>;
  timestamp: string;
}

interface RiskBreakdownItem {
  signal: string;
  count: number;
  weight: number;
  subtotal: number;
}
interface RiskData {
  session_id: string;
  risk_score: number;
  risk_status: string;
  event_counts: Record<string, number>;
  flags: { type: string; severity: string; details: Record<string, unknown>; timestamp: string }[];
  risk_breakdown?: RiskBreakdownItem[];
}

const eventIcons: Record<string, string> = {
  // Original
  tab_switch:        "↔",
  copy_paste:        "📋",
  fullscreen_exit:   "⛶",
  face_not_detected: "👤",
  multiple_faces:    "👥",
  face_occluded:     "🙈",
  // Phase 1
  camera_blocked:    "🚫",
  devtools_open:     "🔧",
  typing_burst:      "⌨",
  // Phase 2
  eye_off_screen:    "👁",
  head_misaligned:   "↗",
  // Phase 3
  audio_violation:   "🔊",
  secondary_speaker: "🎙",
};

const eventColor: Record<string, string> = {
  // Original
  tab_switch:        "border-yellow-400 bg-yellow-50",
  copy_paste:        "border-orange-400 bg-orange-50",
  fullscreen_exit:   "border-yellow-400 bg-yellow-50",
  face_not_detected: "border-red-400 bg-red-50",
  multiple_faces:    "border-red-500 bg-red-50",
  face_occluded:     "border-orange-400 bg-orange-50",
  // Phase 1
  camera_blocked:    "border-red-400 bg-red-50",
  devtools_open:     "border-red-500 bg-red-50",
  typing_burst:      "border-purple-400 bg-purple-50",
  // Phase 2
  eye_off_screen:    "border-yellow-500 bg-yellow-50",
  head_misaligned:   "border-orange-300 bg-orange-50",
  // Phase 3
  audio_violation:   "border-orange-400 bg-orange-50",
  secondary_speaker: "border-red-500 bg-red-50",
};

const riskColor: Record<string, string> = {
  clean: "bg-green-100 text-green-800",
  suspicious: "bg-yellow-100 text-yellow-800",
  flagged: "bg-orange-100 text-orange-800",
  blocked: "bg-red-100 text-red-800",
};

export default function ProctoringDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [risk, setRisk] = useState<RiskData | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const sessionType = searchParams.get("type") || "coding";

    Promise.all([
      api
        .get<RiskData>(`/proctoring/proctoring/status/${id}?session_type=${sessionType}`)
        .catch(() => null),
      api
        .get<{ events: TimelineEvent[] }>(
          `/proctoring/proctoring/sessions/${id}/timeline?session_type=${sessionType}`
        )
        .catch(() => ({ events: [] })),
    ]).then(([r, t]) => {
      setRisk(r);
      setTimeline(t.events);
      setLoading(false);
    });
  }, [id]);

  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;

  const ec = risk?.event_counts ?? {};

  return (
    <RoleGuard roles={["recruiter", "manager", "hr", "admin"]}>
      <button
        type="button"
        onClick={() => router.push("/recruiter/proctoring")}
        className="mb-4 text-sm text-gray-500 hover:text-gray-700"
      >
        ← Back to Proctoring Monitor
      </button>

      <div className="mb-6">
        <h1 className="text-xl font-semibold">Session Proctoring Detail</h1>
        <p className="mt-1 text-sm text-gray-500">Session: {id}</p>
      </div>

      {/* Risk summary */}
      {risk && (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold uppercase text-gray-500">Integrity Score</h2>
              <p className="mt-1 text-3xl font-bold text-gray-800">{risk.risk_score}</p>
            </div>
            <span
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                riskColor[risk.risk_status] ?? "bg-gray-100 text-gray-600"
              }`}
            >
              {risk.risk_status.toUpperCase()}
            </span>
          </div>

          {/* Risk breakdown table */}
          {risk.risk_breakdown && risk.risk_breakdown.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-xs font-semibold uppercase text-gray-500">Signal Breakdown</h3>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left border border-gray-200">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="px-2 py-1 font-semibold">Signal</th>
                      <th className="px-2 py-1 font-semibold">Count</th>
                      <th className="px-2 py-1 font-semibold">Weight</th>
                      <th className="px-2 py-1 font-semibold">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {risk.risk_breakdown.map((item) => (
                      <tr key={item.signal}>
                        <td className="px-2 py-1">{item.signal.replace(/_/g, " ")}</td>
                        <td className="px-2 py-1">{item.count}</td>
                        <td className="px-2 py-1">{item.weight}</td>
                        <td className="px-2 py-1">{item.subtotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Flags */}
      {risk && risk.flags.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-3 text-sm font-semibold uppercase text-gray-500">
            Flags ({risk.flags.length})
          </h2>
          <div className="space-y-2">
            {risk.flags.map((f, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-4 py-2"
              >
                <div className="flex items-center gap-3">
                  <span className="text-lg">{eventIcons[f.type] ?? "⚠"}</span>
                  <div>
                    <span className="text-sm font-medium text-gray-700">
                      {f.type.replace(/_/g, " ")}
                    </span>
                    <span
                      className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${
                        f.severity === "critical"
                          ? "bg-red-100 text-red-700"
                          : f.severity === "high"
                          ? "bg-orange-100 text-orange-700"
                          : f.severity === "medium"
                          ? "bg-yellow-100 text-yellow-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {f.severity}
                    </span>
                  </div>
                </div>
                <span className="text-xs text-gray-400">
                  {f.timestamp ? new Date(f.timestamp).toLocaleTimeString() : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Timeline */}
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase text-gray-500">
          Event Timeline ({timeline.length} events)
        </h2>
        {timeline.length === 0 ? (
          <p className="text-sm text-gray-400">No events recorded.</p>
        ) : (
          <div className="space-y-1">
            {timeline.map((evt) => (
              <div
                key={evt.id}
                className={`flex items-center gap-3 rounded-lg border-l-4 px-4 py-2 ${
                  eventColor[evt.event_type] ?? "border-gray-300 bg-gray-50"
                }`}
              >
                <span className="text-base">{eventIcons[evt.event_type] ?? "•"}</span>
                <div className="flex-1">
                  <span className="text-sm font-medium text-gray-700">
                    {evt.event_type.replace(/_/g, " ")}
                  </span>
                  {evt.event_data && Object.keys(evt.event_data).length > 0 && (
                    <span className="ml-2 text-xs text-gray-400">
                      {JSON.stringify(evt.event_data)}
                    </span>
                  )}
                </div>
                <span className="text-xs text-gray-500">
                  {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
