"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// ── Types ──────────────────────────────────────────────────────────────────
interface LiveFlag {
  eventType: string;
  severity: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

interface RiskStatus {
  risk_score: number;
  risk_status: string;
  event_counts: Record<string, number>;
}

interface Props {
  sessionId: string;
  sessionType?: "interview" | "coding";
  liveFlags: LiveFlag[];
}

// ── Signal catalogue ───────────────────────────────────────────────────────
const SIGNAL_GROUPS = [
  {
    label: "Camera / Face",
    signals: [
      { key: "face_not_detected", icon: "👤", label: "No Face" },
      { key: "multiple_faces",    icon: "👥", label: "Multi Face" },
      { key: "camera_blocked",    icon: "🚫", label: "Cam Blocked" },
    ],
  },
  {
    label: "Gaze & Head",
    signals: [
      { key: "eye_off_screen",  icon: "👁", label: "Gaze Away" },
      { key: "head_misaligned", icon: "↗",  label: "Head Off" },
    ],
  },
  {
    label: "Voice",
    signals: [
      { key: "audio_violation",  icon: "🔊", label: "Audio Alert" },
      { key: "secondary_speaker", icon: "🎙", label: "2nd Speaker" },
    ],
  },
  {
    label: "Browser",
    signals: [
      { key: "tab_switch",      icon: "↔",  label: "Tab Switch" },
      { key: "copy_paste",      icon: "📋", label: "Copy/Paste" },
      { key: "fullscreen_exit", icon: "⛶",  label: "Fullscreen" },
      { key: "devtools_open",   icon: "🔧", label: "DevTools" },
      { key: "typing_burst",    icon: "⌨",  label: "Fast Typing" },
    ],
  },
];

// ── Colour helpers ─────────────────────────────────────────────────────────
const SEVERITY_STYLES: Record<string, string> = {
  critical: "border-red-500/50 bg-red-900/20 text-red-300",
  high:     "border-orange-500/50 bg-orange-900/20 text-orange-300",
  medium:   "border-yellow-500/50 bg-yellow-900/20 text-yellow-300",
  low:      "border-gray-600 bg-gray-800 text-gray-400",
};

const RISK_TEXT: Record<string, string> = {
  clean:     "text-green-400",
  suspicious:"text-yellow-400",
  flagged:   "text-orange-400",
  blocked:   "text-red-400",
};

const RISK_BAR: Record<string, string> = {
  clean:     "bg-green-500",
  suspicious:"bg-yellow-500",
  flagged:   "bg-orange-500",
  blocked:   "bg-red-500",
};

// ── Component ─────────────────────────────────────────────────────────────
export function LiveAnalysisDashboard({
  sessionId,
  sessionType = "interview",
  liveFlags,
}: Props) {
  const [riskData, setRiskData] = useState<RiskStatus | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Poll risk score + event counts every 10 s
  useEffect(() => {
    const fetchRisk = () => {
      api
        .get<RiskStatus>(
          `/proctoring/proctoring/status/${sessionId}?session_type=${sessionType}`
        )
        .then(setRiskData)
        .catch(() => {});
    };

    fetchRisk();
    pollRef.current = setInterval(fetchRisk, 10_000);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [sessionId, sessionType]);

  const ec = riskData?.event_counts ?? {};
  const score = riskData ? Math.round(riskData.risk_score) : 0;
  const status = riskData?.risk_status ?? "clean";

  return (
    <div className="flex w-80 flex-col border-l border-gray-700 bg-gray-900 text-white">
      {/* ── Header ── */}
      <div className="flex items-center justify-between border-b border-gray-700 px-4 py-3">
        <h2 className="text-sm font-semibold">Live Analysis</h2>
        {riskData ? (
          <div className="flex items-center gap-2">
            <span className={`text-xl font-bold tabular-nums ${RISK_TEXT[status]}`}>
              {score}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${RISK_TEXT[status]}`}
            >
              {status}
            </span>
          </div>
        ) : (
          <span className="text-xs text-gray-600 italic">Loading…</span>
        )}
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3">

        {/* Live alert feed — last 5 flags */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Recent Alerts
          </h3>
          {liveFlags.length === 0 ? (
            <p className="text-xs italic text-gray-600">No alerts yet</p>
          ) : (
            <div className="space-y-1">
              {liveFlags.slice(0, 5).map((flag, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between rounded border px-2 py-1.5 text-xs ${
                    SEVERITY_STYLES[flag.severity] ?? SEVERITY_STYLES.low
                  }`}
                >
                  <span className="font-medium capitalize">
                    {flag.eventType.replace(/_/g, " ")}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="uppercase font-semibold opacity-80">
                      {flag.severity}
                    </span>
                    <span className="text-gray-500">
                      {new Date(flag.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Signal groups */}
        {SIGNAL_GROUPS.map((group) => (
          <div key={group.label}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {group.label}
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {group.signals.map((sig) => {
                const count = ec[sig.key] ?? 0;
                const hot = count > 0;
                return (
                  <div
                    key={sig.key}
                    className={`flex items-center justify-between rounded-lg border px-2 py-1.5 transition-colors ${
                      hot
                        ? "border-red-700/60 bg-red-900/20"
                        : "border-gray-700 bg-gray-800"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0 text-sm">{sig.icon}</span>
                      <span className="truncate text-xs text-gray-300">{sig.label}</span>
                    </div>
                    <span
                      className={`ml-1 shrink-0 text-xs font-bold tabular-nums ${
                        hot ? "text-red-400" : "text-gray-600"
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* ── Footer: risk progress bar ── */}
      <div className="border-t border-gray-700 px-4 py-3">
        <div className="mb-1.5 flex justify-between text-xs text-gray-500">
          <span>Risk Score</span>
          <span className={RISK_TEXT[status]}>{score} / 100</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-gray-700">
          <div
            className={`h-full rounded-full transition-all duration-700 ${
              RISK_BAR[status] ?? "bg-green-500"
            }`}
            style={{ width: `${Math.min(score, 100)}%` }}
          />
        </div>
        <p className="mt-1.5 text-right text-xs text-gray-600">
          Updated every 10 s
        </p>
      </div>
    </div>
  );
}
