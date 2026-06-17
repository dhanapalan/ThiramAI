"use client";

interface ProctoringBarProps {
  isActive: boolean;
  faceDetected: boolean;
  multipleFaces: boolean;
  cameraBlocked?: boolean;
  faceOccluded?: boolean;
  devToolsOpen?: boolean;
  typingBurst?: boolean;
  // Phase 2
  gazeAway?: boolean;
  headAligned?: boolean;
  headPose?: { pitch: number; yaw: number; roll: number };
  emotion?: string;
  // Phase 3
  voiceBaselineReady?: boolean;
  secondarySpeaker?: boolean;
  voiceInfo?: { pitchHz: number; baselinePitchHz: number; deviation: number } | null;
  // Phase 4
  phoneDetected?: boolean;
  objectDetected?: boolean;
  livenessOk?: boolean;
  eventCounts: Record<string, number>;
}

// Emotion → colour mapping for the badge
const EMOTION_COLORS: Record<string, string> = {
  happy: "bg-green-100 text-green-700",
  neutral: "bg-gray-100 text-gray-600",
  surprised: "bg-blue-100 text-blue-700",
  sad: "bg-blue-50 text-blue-500",
  angry: "bg-red-100 text-red-700",
  fearful: "bg-yellow-100 text-yellow-700",
  disgusted: "bg-orange-100 text-orange-700",
};

export function ProctoringBar({
  isActive,
  faceDetected,
  multipleFaces,
  cameraBlocked = false,
  faceOccluded = false,
  devToolsOpen = false,
  typingBurst = false,
  gazeAway = false,
  headAligned = true,
  headPose,
  emotion,
  voiceBaselineReady = false,
  secondarySpeaker = false,
  voiceInfo,
  phoneDetected = false,
  objectDetected = false,
  livenessOk = true,
  eventCounts,
}: ProctoringBarProps) {
  const tabSwitches = eventCounts["tab_switch"] || 0;
  const copyPastes = eventCounts["copy_paste"] || 0;
  const fullscreenExits = eventCounts["fullscreen_exit"] || 0;
  const devToolsCount = eventCounts["devtools_open"] || 0;
  const typingBursts = eventCounts["typing_burst"] || 0;
  const cameraBlockCount = eventCounts["camera_blocked"] || 0;
  const gazeViolations = eventCounts["eye_off_screen"] || 0;
  const headViolations = eventCounts["head_misaligned"] || 0;
  const secondarySpeakerCount = eventCounts["secondary_speaker"] || 0;
  const faceOccludedCount = eventCounts["face_occluded"] || 0;
  const emotionUnusualCount = eventCounts["emotion_unusual"] || 0;
  const phoneCount = eventCounts["phone_detected"] || 0;
  const objectCount = eventCounts["object_detected"] || 0;
  const deepfakeCount = eventCounts["deepfake_detected"] || 0;

  const emotionClass =
    EMOTION_COLORS[emotion ?? "neutral"] ?? "bg-gray-100 text-gray-600";

  const faceStatus = !isActive
    ? { color: "bg-gray-400", label: "Webcam off" }
    : cameraBlocked
    ? { color: "bg-red-500", label: "Camera blocked" }
    : multipleFaces
    ? { color: "bg-red-500", label: "Multiple faces" }
    : faceOccluded
    ? { color: "bg-orange-400", label: "Face occluded" }
    : faceDetected
    ? { color: "bg-green-500", label: "Face OK" }
    : { color: "bg-red-500", label: "No face" };

  return (
    <div className="flex items-center gap-4 text-xs">
      {/* Face / camera status indicator */}
      <div className="flex items-center gap-1.5">
        <span className={`inline-block h-2 w-2 rounded-full ${faceStatus.color}`} />
        <span className="text-gray-600">{faceStatus.label}</span>
      </div>

      {/* Gaze status */}
      {isActive && (
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              gazeAway ? "bg-yellow-400" : "bg-green-500"
            }`}
          />
          <span className="text-gray-600">
            {gazeAway ? "Gaze away" : "Gaze OK"}
          </span>
        </div>
      )}

      {/* Head alignment status */}
      {isActive && (
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              headAligned ? "bg-green-500" : "bg-orange-400"
            }`}
          />
          <span className="text-gray-600">
            {headAligned
              ? "Head OK"
              : headPose
              ? `Off-center (y:${headPose.yaw.toFixed(2)})`
              : "Off-center"}
          </span>
        </div>
      )}

      {/* Emotion badge */}
      {isActive && emotion && emotion !== "neutral" && (
        <span className={`rounded px-1.5 py-0.5 capitalize ${emotionClass}`}>
          {emotion}
        </span>
      )}

      {/* Voice identity status */}
      {isActive && (
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              !voiceBaselineReady
                ? "bg-gray-400"
                : secondarySpeaker
                ? "bg-red-500"
                : "bg-green-500"
            }`}
          />
          <span className="text-gray-600">
            {!voiceBaselineReady
              ? "Voice calibrating…"
              : secondarySpeaker
              ? `2nd speaker (${voiceInfo?.deviation ?? 0} Hz off)`
              : voiceInfo
              ? `Voice OK (${voiceInfo.pitchHz} Hz)`
              : "Voice OK"}
          </span>
        </div>
      )}

      {/* Secondary speaker live alert */}
      {secondarySpeaker && (
        <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 font-medium">
          2nd speaker detected
        </span>
      )}

      {/* DevTools — show live indicator when open */}
      {devToolsOpen && (
        <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 font-medium">
          DevTools open
        </span>
      )}

      {/* Typing burst — show live indicator */}
      {typingBurst && (
        <span className="rounded bg-purple-100 px-1.5 py-0.5 text-purple-700">
          Fast typing
        </span>
      )}

      {/* Phone detected live alert */}
      {phoneDetected && (
        <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 font-medium">
          Phone detected
        </span>
      )}

      {/* Suspicious object live alert */}
      {objectDetected && (
        <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 font-medium">
          Object in frame
        </span>
      )}

      {/* Liveness failure */}
      {!livenessOk && (
        <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700 font-medium">
          Liveness failed
        </span>
      )}

      {/* Violation counts */}
      {tabSwitches > 0 && (
        <span className="rounded bg-yellow-50 px-1.5 py-0.5 text-yellow-700">
          Tab: {tabSwitches}
        </span>
      )}
      {copyPastes > 0 && (
        <span className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-700">
          Copy: {copyPastes}
        </span>
      )}
      {fullscreenExits > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          FS Exit: {fullscreenExits}
        </span>
      )}
      {devToolsCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          DevTools: {devToolsCount}
        </span>
      )}
      {typingBursts > 0 && (
        <span className="rounded bg-purple-50 px-1.5 py-0.5 text-purple-700">
          Burst: {typingBursts}
        </span>
      )}
      {cameraBlockCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          Cam blocked: {cameraBlockCount}
        </span>
      )}
      {gazeViolations > 0 && (
        <span className="rounded bg-yellow-50 px-1.5 py-0.5 text-yellow-700">
          Gaze off: {gazeViolations}
        </span>
      )}
      {headViolations > 0 && (
        <span className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-700">
          Head off: {headViolations}
        </span>
      )}
      {secondarySpeakerCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          2nd speaker: {secondarySpeakerCount}
        </span>
      )}
      {faceOccludedCount > 0 && (
        <span className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-700">
          Occluded: {faceOccludedCount}
        </span>
      )}
      {emotionUnusualCount > 0 && (
        <span className="rounded bg-yellow-50 px-1.5 py-0.5 text-yellow-700">
          Emotion: {emotionUnusualCount}
        </span>
      )}
      {phoneCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          Phone: {phoneCount}
        </span>
      )}
      {objectCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">
          Object: {objectCount}
        </span>
      )}
      {deepfakeCount > 0 && (
        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700 font-semibold">
          Deepfake: {deepfakeCount}
        </span>
      )}
    </div>
  );
}
