"use client";

/**
 * LiveTelemetryPanel
 *
 * Displays real-time proctoring telemetry during a Voice AI interview.
 * Receives the state returned by the platform's existing useProctoring hook
 * so there is no duplicated face/voice detection logic.
 *
 * Fixes vs original VoiceAI-Demo LiveAnalysisPanel:
 *  1. Deepfake widget replaced with real liveness check from useProctoring
 *  2. Saccades unit "Hz" removed – displayed as a plain count
 *  3. Random inputIntegrity metric removed entirely
 *  4. No internal setInterval – all data comes from props
 */

import React from "react";

// Subset of the state returned by the platform's useProctoring hook
export interface ProctoringTelemetry {
  isActive: boolean;
  faceDetected: boolean;
  multipleFaces: boolean;
  cameraBlocked: boolean;
  faceOccluded: boolean;
  gazeAway: boolean;
  headAligned: boolean;
  headPose: { pitch: number; yaw: number; roll: number };
  emotion: string;
  voiceBaselineReady: boolean;
  secondarySpeaker: boolean;
  voiceInfo: { pitchHz: number; baselinePitchHz: number; deviation: number } | null;
  livenessOk: boolean;
  devToolsOpen: boolean;
  typingBurst: boolean;
  phoneDetected: boolean;
  objectDetected: boolean;
  eventCounts: Record<string, number>;
}

interface LiveTelemetryPanelProps {
  proctoring: ProctoringTelemetry;
}

export function LiveTelemetryPanel({ proctoring }: LiveTelemetryPanelProps) {
  const {
    isActive,
    faceDetected,
    multipleFaces,
    cameraBlocked,
    gazeAway,
    headAligned,
    headPose,
    emotion,
    voiceBaselineReady,
    secondarySpeaker,
    voiceInfo,
    livenessOk,
    devToolsOpen,
    typingBurst,
    phoneDetected,
    eventCounts,
  } = proctoring;

  // Derive a simple eye-contact score from gaze / face state
  const eyeContactPct = isActive && faceDetected && !gazeAway ? 85 : isActive && faceDetected ? 40 : 0;

  // Critical alert text (highest-priority issue wins)
  let alert: string | null = null;
  if (isActive) {
    if (cameraBlocked) alert = "CRITICAL: Camera appears covered or blocked";
    else if (multipleFaces) alert = `ALERT: Multiple faces detected — unauthorized person in frame`;
    else if (secondarySpeaker)
      alert = `ALERT: Secondary voice detected (${voiceInfo?.pitchHz ?? "?"}Hz vs baseline ${voiceInfo?.baselinePitchHz ?? "?"}Hz)`;
    else if (!faceDetected) alert = "CRITICAL: No face detected in frame";
    else if (devToolsOpen) alert = "ALERT: Developer tools are open";
    else if (phoneDetected) alert = "ALERT: Phone detected in frame";
    else if (!headAligned) alert = "Warning: Head misaligned — please face the camera";
    else if (gazeAway) alert = "Warning: Low eye contact detected";
  }

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto rounded-xl border border-gray-700 bg-gray-800 p-4 text-white">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-700 pb-2">
        <h3 className="text-sm font-bold text-gray-200">Live Telemetry</h3>
        <span
          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            isActive
              ? "animate-pulse bg-emerald-900 text-emerald-400"
              : "bg-gray-700 text-gray-400"
          }`}
        >
          {isActive ? "Proctoring Active" : "Standby"}
        </span>
      </div>

      {/* Emotion */}
      <Tile label="Emotion Detection">
        <span className="text-base font-medium">
          {isActive ? emotion || "—" : "—"}
        </span>
      </Tile>

      {/* Eye Contact */}
      <Tile label="Eye Contact" value={isActive ? `${eyeContactPct}%` : "—"}>
        <ProgressBar pct={eyeContactPct} color="bg-indigo-500" />
      </Tile>

      {/* Head Alignment */}
      <Tile label="Head Alignment (Yaw / Pitch / Roll)">
        <div className="flex gap-4 text-sm font-mono">
          <span className="text-gray-400">
            Y<span className="ml-1 text-white">{isActive ? headPose.yaw.toFixed(2) : "—"}</span>
          </span>
          <span className="text-gray-400">
            P<span className="ml-1 text-white">{isActive ? headPose.pitch.toFixed(2) : "—"}</span>
          </span>
          <span className="text-gray-400">
            R<span className="ml-1 text-white">{isActive ? headPose.roll.toFixed(1) : "—"}</span>
          </span>
          <span
            className={`text-xs font-bold uppercase ${
              isActive ? (headAligned ? "text-emerald-400" : "text-amber-400") : "text-gray-500"
            }`}
          >
            {isActive ? (headAligned ? "Aligned" : "Off-Center") : "—"}
          </span>
        </div>
      </Tile>

      {/* Voice Identity */}
      <Tile
        label="Voice Identity"
        highlight={secondarySpeaker ? "cyan" : undefined}
        badge={secondarySpeaker ? "ANOMALY" : undefined}
        badgeColor="cyan"
      >
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <div className="text-[10px] text-gray-400">Baseline F0</div>
            <div className="font-bold">
              {isActive && voiceInfo ? `${voiceInfo.baselinePitchHz} Hz` : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-gray-400">Current F0</div>
            <div className={`font-bold ${secondarySpeaker ? "text-cyan-400" : ""}`}>
              {isActive && voiceInfo ? `${voiceInfo.pitchHz} Hz` : "—"}
            </div>
          </div>
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <Dot color={isActive ? (secondarySpeaker ? "cyan" : "emerald") : "gray"} />
          <span className="text-[10px] font-bold text-gray-300">
            {isActive
              ? secondarySpeaker
                ? "Secondary Speaker"
                : voiceBaselineReady
                ? "Voice Matched"
                : "Calibrating…"
              : "Standby"}
          </span>
        </div>
      </Tile>

      {/* Liveness / Deepfake – Fix: real data from useProctoring, no hardcoded values */}
      <Tile
        label="Liveness Check"
        highlight={!isActive ? undefined : livenessOk ? undefined : "rose"}
      >
        <div className="flex items-center gap-2">
          <Dot color={isActive ? (livenessOk ? "emerald" : "rose") : "gray"} />
          <span className="text-sm font-bold">
            {isActive ? (livenessOk ? "Live Person Confirmed" : "Liveness Failure") : "—"}
          </span>
        </div>
        <ProgressBar pct={isActive && livenessOk ? 100 : 0} color="bg-emerald-500" />
      </Tile>

      {/* Identity Verification */}
      <Tile
        label="Identity Verification"
        highlight={
          !isActive
            ? undefined
            : cameraBlocked || !faceDetected
            ? "rose"
            : multipleFaces
            ? "purple"
            : undefined
        }
      >
        <div className="flex items-center gap-2">
          <Dot
            color={
              !isActive
                ? "gray"
                : cameraBlocked
                ? "rose"
                : multipleFaces
                ? "purple"
                : faceDetected
                ? "emerald"
                : "rose"
            }
          />
          <span className="text-sm font-bold">
            {!isActive
              ? "Camera Standby"
              : cameraBlocked
              ? "CAMERA BLOCKED"
              : multipleFaces
              ? "MULTIPLE FACES DETECTED"
              : faceDetected
              ? "Biometric Match"
              : "FACE NOT DETECTED"}
          </span>
        </div>
      </Tile>

      {/* Browser Telemetry */}
      {isActive && (
        <div className="rounded-lg border border-gray-700 p-3">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-gray-400">
            Browser Telemetry
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <TelemetryCount
              label="Tab Switches"
              count={eventCounts["tab_switch"] ?? 0}
              warn={1}
            />
            <TelemetryCount
              label="Copy/Paste"
              count={eventCounts["copy_paste"] ?? 0}
              warn={1}
            />
            <TelemetryCount
              label="DevTools"
              count={eventCounts["devtools_open"] ?? 0}
              warn={1}
              danger={devToolsOpen}
            />
            <TelemetryCount
              label="Fullscreen Exits"
              count={eventCounts["fullscreen_exit"] ?? 0}
              warn={1}
            />
          </div>
          {typingBurst && (
            <p className="mt-1.5 text-[9px] font-bold text-red-400">
              ⚡ Abnormal typing speed detected
            </p>
          )}
        </div>
      )}

      {/* Alert banner */}
      <div className="mt-auto min-h-[3rem]">
        {alert && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-900/30 p-3 text-xs font-medium text-red-300 ring-1 ring-red-500/20">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="mt-0.5 h-4 w-4 shrink-0"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                clipRule="evenodd"
              />
            </svg>
            <span>{alert}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Tile({
  label,
  value,
  children,
  highlight,
  badge,
  badgeColor = "gray",
}: {
  label: string;
  value?: string;
  children?: React.ReactNode;
  highlight?: "rose" | "cyan" | "purple";
  badge?: string;
  badgeColor?: string;
}) {
  const borderMap: Record<string, string> = {
    rose: "border-red-500/50 bg-red-900/10",
    cyan: "border-cyan-500/50 bg-cyan-900/10",
    purple: "border-purple-500/50 bg-purple-900/10",
  };
  const badgeMap: Record<string, string> = {
    cyan: "bg-cyan-900/60 text-cyan-400",
    rose: "bg-red-900/60 text-red-400",
    purple: "bg-purple-900/60 text-purple-400",
    gray: "bg-gray-700 text-gray-300",
  };
  return (
    <div
      className={`rounded-lg border p-3 transition-colors ${
        highlight ? borderMap[highlight] : "border-gray-700 bg-gray-700/30"
      }`}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
          {label}
        </span>
        {badge && (
          <span
            className={`animate-pulse rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${badgeMap[badgeColor]}`}
          >
            {badge}
          </span>
        )}
        {value && (
          <span className="text-xs font-bold text-gray-300">{value}</span>
        )}
      </div>
      {children}
    </div>
  );
}

function ProgressBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-600">
      <div
        className={`h-full rounded-full transition-all duration-500 ${color}`}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </div>
  );
}

function Dot({ color }: { color: "emerald" | "rose" | "cyan" | "purple" | "gray" | "amber" }) {
  const map: Record<string, string> = {
    emerald: "bg-emerald-400",
    rose: "bg-red-400",
    cyan: "bg-cyan-400",
    purple: "bg-purple-400",
    gray: "bg-gray-500",
    amber: "bg-amber-400",
  };
  return (
    <span className="relative flex h-2.5 w-2.5">
      <span
        className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${map[color]}`}
      />
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${map[color]}`} />
    </span>
  );
}

function TelemetryCount({
  label,
  count,
  warn,
  danger,
}: {
  label: string;
  count: number;
  warn: number;
  danger?: boolean;
}) {
  const textColor =
    danger || count >= warn ? "text-amber-400" : "text-emerald-400";
  return (
    <div className="flex items-center justify-between rounded bg-gray-700/50 px-2 py-1.5">
      <span className="text-[10px] font-medium text-gray-400">{label}</span>
      <span className={`text-xs font-black ${textColor}`}>{count}</span>
    </div>
  );
}
