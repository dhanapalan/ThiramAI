"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { candidateApi } from "@/lib/api";

// ── TF.js singleton init ────────────────────────────────────────────────────
// face-detection, face-api.js, and coco-ssd all import @tensorflow/tfjs-core.
// Webpack aliases (next.config.js) force all three to the same module instance,
// but we still need TF.js fully ready (backend registered) before any model
// calls setBackend or loads kernels.  A single shared Promise guarantees that.
let _tfjsReady: Promise<void> | null = null;
function ensureTfjsReady(): Promise<void> {
  if (!_tfjsReady) {
    _tfjsReady = import("@tensorflow/tfjs").then(async (tf) => {
      await tf.ready();
    });
  }
  return _tfjsReady;
}

// ── Types ──
interface ProctoringEvent {
  session_id: string;
  session_type: string;
  event_type: string;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

interface ProctoringState {
  isActive: boolean;
  webcamStream: MediaStream | null;
  faceDetected: boolean;
  multipleFaces: boolean;
  audioViolation: boolean;
  cameraBlocked: boolean;
  faceOccluded: boolean;
  devToolsOpen: boolean;
  typingBurst: boolean;
  // Phase 2
  gazeAway: boolean;
  headAligned: boolean;
  headPose: { pitch: number; yaw: number; roll: number };
  emotion: string;
  // Phase 3
  voiceBaselineReady: boolean;
  secondarySpeaker: boolean;
  voiceInfo: { pitchHz: number; baselinePitchHz: number; deviation: number } | null;
  // Phase 4
  phoneDetected: boolean;
  objectDetected: boolean;
  livenessOk: boolean;
  eventCounts: Record<string, number>;
  lastEvent: string | null;
}

interface UseProctoringOptions {
  sessionId: string;
  sessionType?: "coding" | "interview";
  enabled?: boolean;
  faceCheckInterval?: number; // ms between face checks (default 3000)
  batchInterval?: number;     // ms between batch sends (default 5000)
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

// ── Raw fetch for proctoring (bypasses candidateApi to avoid auth issues) ──
async function sendProctoringEvents(events: ProctoringEvent[]) {
  if (events.length === 0) return;
  const token = typeof window !== "undefined" ? localStorage.getItem("candidate_token") : null;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  try {
    if (events.length === 1) {
      await fetch(`${API_BASE}/candidate-proctoring/proctoring/events`, {
        method: "POST",
        headers,
        body: JSON.stringify(events[0]),
      });
    } else {
      await fetch(`${API_BASE}/candidate-proctoring/proctoring/events/batch`, {
        method: "POST",
        headers,
        body: JSON.stringify({ events }),
      });
    }
  } catch {
    // Silent fail — don't interrupt the candidate's test
  }
}

export function useProctoring(options: UseProctoringOptions) {
  const {
    sessionId,
    sessionType = "coding",
    enabled = true,
    faceCheckInterval = 3000,
    batchInterval = 5000,
  } = options;

  const [state, setState] = useState<ProctoringState>({
    isActive: false,
    webcamStream: null,
    faceDetected: true,
    multipleFaces: false,
    audioViolation: false,
    cameraBlocked: false,
    faceOccluded: false,
    devToolsOpen: false,
    typingBurst: false,
    gazeAway: false,
    headAligned: true,
    headPose: { pitch: 0, yaw: 0, roll: 0 },
    emotion: "neutral",
    voiceBaselineReady: false,
    secondarySpeaker: false,
    voiceInfo: null,
    phoneDetected: false,
    objectDetected: false,
    livenessOk: true,
    eventCounts: {},
    lastEvent: null,
  });

  const eventQueue = useRef<ProctoringEvent[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectorRef = useRef<any>(null);
  const faceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const batchTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const devToolsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countsRef = useRef<Record<string, number>>({});

  // Typing burst detection refs
  const keystrokeTimestamps = useRef<number[]>([]);
  const typingBurstCooldown = useRef(false);

  // Phase 2 refs
  const advancedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gazeStreakRef = useRef(0);
  const headStreakRef = useRef(0);
  const emotionStreakRef = useRef(0);
  const faceOccludedStreakRef = useRef(0);
  // Deepfake / liveness refs (used in Phase 2)
  const lastBlinkTimeRef = useRef<number>(Date.now());
  const isBlinkingRef = useRef(false);
  const faceCentroidsRef = useRef<Array<{ x: number; y: number }>>([]);
  const deepfakeStreakRef = useRef(0);

  // Phase 4 refs — object detection (COCO-SSD)
  const cocoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phoneStreakRef = useRef(0);
  const objectStreakRef = useRef(0);

  // Phase 3 refs — voice identity
  const voiceBaselineRef = useRef<{
    pitchHz: number;
    pitchStdDev: number;
    spectralCentroid: number;
  } | null>(null);
  const voiceSamplesRef = useRef<Array<{ pitchHz: number; spectralCentroid: number }>>([]);
  const voiceStreakRef = useRef(0);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Queue an event ──
  const queueEvent = useCallback(
    (eventType: string, metadata?: Record<string, unknown>) => {
      const evt: ProctoringEvent = {
        session_id: sessionId,
        session_type: sessionType,
        event_type: eventType,
        timestamp: Date.now() / 1000,
        metadata,
      };
      eventQueue.current.push(evt);
      countsRef.current[eventType] = (countsRef.current[eventType] || 0) + 1;
      setState((prev) => ({
        ...prev,
        eventCounts: { ...countsRef.current },
        lastEvent: eventType,
      }));
    },
    [sessionId, sessionType]
  );

  // ── Flush event queue ──
  const flushEvents = useCallback(() => {
    if (eventQueue.current.length === 0) return;
    const batch = [...eventQueue.current];
    eventQueue.current = [];
    sendProctoringEvents(batch);
  }, []);

  // ── Tab switch detection ──
  // Only use visibilitychange — window.blur fires on every focus loss (DevTools,
  // alt-tab, etc.) and would double-count alongside visibilitychange on real tab switches.
  useEffect(() => {
    if (!enabled) return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        queueEvent("tab_switch", { direction: "away" });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, queueEvent]);

  // ── Copy/paste detection ──
  useEffect(() => {
    if (!enabled) return;
    const onCopy = () => queueEvent("copy_paste", { action: "copy" });
    const onPaste = () => queueEvent("copy_paste", { action: "paste" });
    const onCut = () => queueEvent("copy_paste", { action: "cut" });
    document.addEventListener("copy", onCopy);
    document.addEventListener("paste", onPaste);
    document.addEventListener("cut", onCut);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("cut", onCut);
    };
  }, [enabled, queueEvent]);

  // ── Fullscreen exit detection ──
  useEffect(() => {
    if (!enabled) return;
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        queueEvent("fullscreen_exit");
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [enabled, queueEvent]);

  // ── DevTools detection ──
  useEffect(() => {
    if (!enabled) return;
    let devToolsWasOpen = false;

    const check = () => {
      // A reliable cross-browser heuristic: measure time taken by a debugger statement
      const threshold = 160;
      const start = performance.now();
      // eslint-disable-next-line no-debugger
      debugger; // pauses only when DevTools is open
      const elapsed = performance.now() - start;
      const isOpen = elapsed > threshold;

      if (isOpen && !devToolsWasOpen) {
        devToolsWasOpen = true;
        queueEvent("devtools_open");
        setState((prev) => ({ ...prev, devToolsOpen: true }));
      } else if (!isOpen && devToolsWasOpen) {
        devToolsWasOpen = false;
        setState((prev) => ({ ...prev, devToolsOpen: false }));
      }
    };

    devToolsTimerRef.current = setInterval(check, 2000);
    return () => {
      if (devToolsTimerRef.current) clearInterval(devToolsTimerRef.current);
    };
  }, [enabled, queueEvent]);

  // ── Typing burst detection (>150 WPM) ──
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = () => {
      const now = Date.now();
      keystrokeTimestamps.current.push(now);
      // Keep only the last 30 keystrokes
      if (keystrokeTimestamps.current.length > 30) {
        keystrokeTimestamps.current.shift();
      }

      const stamps = keystrokeTimestamps.current;
      if (stamps.length < 10) return; // Need at least 10 keystrokes to calculate

      const windowMs = stamps[stamps.length - 1] - stamps[0];
      if (windowMs <= 0) return;

      // Estimate WPM: average word = 5 chars
      const wpm = (stamps.length / 5) / (windowMs / 60000);

      if (wpm > 150 && !typingBurstCooldown.current) {
        typingBurstCooldown.current = true;
        queueEvent("typing_burst", { wpm: Math.round(wpm) });
        setState((prev) => ({ ...prev, typingBurst: true }));
        setTimeout(() => {
          typingBurstCooldown.current = false;
          setState((prev) => ({ ...prev, typingBurst: false }));
        }, 5000);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled, queueEvent]);

  // ── Face detection via TensorFlow.js + MediaPipe ──
  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function initFaceDetection() {
      try {
        // Request webcam
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240, facingMode: "user" },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        // ── Audio violation detection ──
        const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        const analyser = audioContext.createAnalyser();
        const microphone = audioContext.createMediaStreamSource(stream);
        microphone.connect(analyser);
        analyser.fftSize = 256;
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const checkAudio = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((prev, cur) => prev + cur) / dataArray.length;
          if (average > 60) { // Threshold for loud noise
            queueEvent("audio_violation", { sensitivity: average });
            setState((prev) => ({ ...prev, audioViolation: true }));
            setTimeout(() => setState((prev) => ({ ...prev, audioViolation: false })), 2000);
          }
          requestAnimationFrame(checkAudio);
        };
        checkAudio();

        // ── Phase 3: Voice identity / secondary speaker detection ──

        // Autocorrelation-based fundamental frequency (F0) detector
        const detectPitch = (va: AnalyserNode, sampleRate: number): number | null => {
          const bufLen = va.fftSize;
          const buf = new Float32Array(bufLen);
          va.getFloatTimeDomainData(buf);

          // RMS energy gate — skip silence
          let rms = 0;
          for (let i = 0; i < bufLen; i++) rms += buf[i] * buf[i];
          rms = Math.sqrt(rms / bufLen);
          if (rms < 0.01) return null;

          // Search for F0 between 70 Hz and 400 Hz
          const minLag = Math.floor(sampleRate / 400);
          const maxLag = Math.floor(sampleRate / 70);
          let bestCorr = 0;
          let bestLag = minLag;
          for (let lag = minLag; lag <= maxLag && lag < bufLen; lag++) {
            let corr = 0;
            for (let i = 0; i < bufLen - lag; i++) corr += buf[i] * buf[i + lag];
            if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
          }

          // Require minimum normalised correlation strength
          const normCorr = bestCorr / (rms * rms * (bufLen - bestLag));
          if (normCorr < 0.3) return null;

          return sampleRate / bestLag; // Hz
        };

        // Spectral centroid — captures vocal timbre / brightness
        const getSpectralCentroid = (va: AnalyserNode): number => {
          const freqData = new Uint8Array(va.frequencyBinCount);
          va.getByteFrequencyData(freqData);
          let weightedSum = 0;
          let totalEnergy = 0;
          for (let i = 0; i < freqData.length; i++) {
            weightedSum += i * freqData[i];
            totalEnergy += freqData[i];
          }
          return totalEnergy > 0 ? weightedSum / totalEnergy : 0;
        };

        // Dedicated high-resolution voice analyser (separate from the volume checker)
        const voiceAnalyser = audioContext.createAnalyser();
        voiceAnalyser.fftSize = 2048;
        voiceAnalyser.smoothingTimeConstant = 0.3;
        microphone.connect(voiceAnalyser);

        const sampleRate = audioContext.sampleRate;
        const MULTIVOICE_STREAK_THRESHOLD = 3;

        voiceTimerRef.current = setInterval(() => {
          if (cancelled) return;

          const pitchHz = detectPitch(voiceAnalyser, sampleRate);
          if (pitchHz === null) return; // silence — skip

          const spectralCentroid = getSpectralCentroid(voiceAnalyser);
          const sample = { pitchHz, spectralCentroid };

          // ── Calibration: collect first 10 voiced samples as baseline ──
          if (!voiceBaselineRef.current) {
            voiceSamplesRef.current.push(sample);
            if (voiceSamplesRef.current.length >= 10) {
              const samples = voiceSamplesRef.current;
              const avgPitch = samples.reduce((s, v) => s + v.pitchHz, 0) / samples.length;
              const avgCentroid = samples.reduce((s, v) => s + v.spectralCentroid, 0) / samples.length;
              const pitchVariance = samples.reduce((s, v) => s + (v.pitchHz - avgPitch) ** 2, 0) / samples.length;
              voiceBaselineRef.current = {
                pitchHz: avgPitch,
                pitchStdDev: Math.sqrt(pitchVariance),
                spectralCentroid: avgCentroid,
              };
              setState((prev) => ({ ...prev, voiceBaselineReady: true }));
            }
            return;
          }

          // ── Detection: compare current voice to baseline ──
          const baseline = voiceBaselineRef.current;
          const pitchDeviation = Math.abs(pitchHz - baseline.pitchHz);
          const pitchThreshold = Math.max(40, baseline.pitchStdDev * 3.5);
          const isPitchAnomaly = pitchDeviation > pitchThreshold;

          const centroidDeviation = Math.abs(spectralCentroid - baseline.spectralCentroid);
          const isCentroidAnomaly = centroidDeviation > baseline.spectralCentroid * 0.4;

          // Both pitch AND timbre must shift — avoids false positives
          const isVoiceAnomaly = isPitchAnomaly && isCentroidAnomaly;

          if (isVoiceAnomaly) {
            voiceStreakRef.current += 1;
            if (voiceStreakRef.current >= MULTIVOICE_STREAK_THRESHOLD) {
              queueEvent("secondary_speaker", {
                currentPitch: Math.round(pitchHz),
                baselinePitch: Math.round(baseline.pitchHz),
                deviation: Math.round(pitchDeviation),
              });
              voiceStreakRef.current = 0;
              setState((prev) => ({ ...prev, secondarySpeaker: true }));
              setTimeout(() => setState((prev) => ({ ...prev, secondarySpeaker: false })), 4000);
            }
          } else {
            voiceStreakRef.current = 0;
          }

          setState((prev) => ({
            ...prev,
            voiceInfo: {
              pitchHz: Math.round(pitchHz),
              baselinePitchHz: Math.round(baseline.pitchHz),
              deviation: Math.round(pitchDeviation),
            },
          }));
        }, 500); // Check twice per second

        setState((prev) => ({ ...prev, webcamStream: stream, isActive: true }));

        // Create hidden video element for face detection
        const video = document.createElement("video");
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        video.muted = true;
        await video.play();
        videoRef.current = video;

        // Create canvas for drawing (hidden)
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 240;
        canvasRef.current = canvas;

        // Ensure TF.js is fully initialised before any model loads.
        // All three TF.js-based packages are aliased to the same @tensorflow/tfjs-core
        // (see next.config.js webpack alias), so initialising once here prevents
        // "Platform browser already set" / clone_ crashes from competing registrations.
        await ensureTfjsReady();
        const faceDetection = await import("@tensorflow-models/face-detection");

        const detector = await faceDetection.createDetector(
          faceDetection.SupportedModels.MediaPipeFaceDetector,
          {
            runtime: "tfjs",
            maxFaces: 5,
          }
        );
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        detectorRef.current = detector;

        // ── Camera block detection helper (brightness analysis) ──
        const isCameraBlocked = (): boolean => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas) return false;
          const ctx = canvas.getContext("2d");
          if (!ctx) return false;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
          let total = 0;
          for (let i = 0; i < data.length; i += 4) {
            // Perceived brightness: 0.299R + 0.587G + 0.114B
            total += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          }
          const avgBrightness = total / (data.length / 4);
          return avgBrightness < 15; // Very dark frame = blocked/covered
        };

        // Start periodic face checking
        faceTimerRef.current = setInterval(async () => {
          if (!detectorRef.current || !videoRef.current) return;
          try {
            // Camera block check
            if (isCameraBlocked()) {
              queueEvent("camera_blocked");
              setState((prev) => ({ ...prev, cameraBlocked: true, faceDetected: false }));
              return;
            }
            setState((prev) => ({ ...prev, cameraBlocked: false }));

            const faces = await detectorRef.current.estimateFaces(videoRef.current);
            const faceCount = faces.length;

            if (faceCount === 0) {
              queueEvent("face_not_detected");
              setState((prev) => ({ ...prev, faceDetected: false, multipleFaces: false }));
            } else if (faceCount > 1) {
              queueEvent("multiple_faces", { count: faceCount });
              setState((prev) => ({ ...prev, faceDetected: true, multipleFaces: true }));
            } else {
              setState((prev) => ({ ...prev, faceDetected: true, multipleFaces: false }));
            }
          } catch {
            // Detection error — ignore silently
          }
        }, faceCheckInterval);
      } catch {
        // Webcam not available — still track other signals
        setState((prev) => ({ ...prev, isActive: true }));
      }
    }

    initFaceDetection();

    return () => {
      cancelled = true;
      if (faceTimerRef.current) clearInterval(faceTimerRef.current);
      if (videoRef.current) {
        const stream = videoRef.current.srcObject as MediaStream | null;
        stream?.getTracks().forEach((t) => t.stop());
        videoRef.current = null;
      }
      detectorRef.current = null;
    };
  }, [enabled, faceCheckInterval, queueEvent]);

  // ── Phase 2: Gaze tracking, head alignment, emotion detection (face-api.js) ──
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    // Helper: average an array of numbers
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    // Helper: Euclidean distance between two 2D points
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

    async function initAdvancedAnalysis() {
      // Give the main face detection a head start
      await new Promise((resolve) => setTimeout(resolve, 3000));
      if (cancelled) return;

      try {
        // Ensure TF.js is ready before face-api.js loads (reuses same promise)
        await ensureTfjsReady();
        // Dynamically import face-api.js (browser only)
        const faceapi = await import("face-api.js");
        if (cancelled) return;

        const MODEL_URL =
          "https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights";

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
        ]);
        if (cancelled) return;

        advancedTimerRef.current = setInterval(async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const detections = await (faceapi as any)
              .detectAllFaces(
                videoRef.current,
                new (faceapi as any).TinyFaceDetectorOptions()
              )
              .withFaceLandmarks()
              .withFaceExpressions();

            if (!detections || detections.length === 0) return;

            const { landmarks, expressions, detection } = detections[0];
            const positions: Array<{ x: number; y: number }> =
              landmarks.positions;

            // ── Face occlusion detection (low detection confidence = partial cover) ──
            const detectionScore: number = detection.score;
            if (detectionScore < 0.5) {
              faceOccludedStreakRef.current += 1;
              if (faceOccludedStreakRef.current >= 2) {
                queueEvent("face_occluded", { confidence: Math.round(detectionScore * 100) });
                faceOccludedStreakRef.current = 0;
                setState((prev) => ({ ...prev, faceOccluded: true }));
                setTimeout(() => setState((prev) => ({ ...prev, faceOccluded: false })), 5000);
              }
            } else {
              faceOccludedStreakRef.current = 0;
              setState((prev) => ({ ...prev, faceOccluded: false }));
            }

            // ── Emotion detection ──
            const SUSPICIOUS_EMOTIONS = new Set(["fearful", "angry", "disgusted"]);
            const dominantEmotion = (
              Object.entries(expressions) as [string, number][]
            ).sort((a, b) => b[1] - a[1])[0][0];
            if (SUSPICIOUS_EMOTIONS.has(dominantEmotion)) {
              emotionStreakRef.current += 1;
              if (emotionStreakRef.current >= 2) {
                queueEvent("emotion_unusual", { emotion: dominantEmotion });
                emotionStreakRef.current = 0;
              }
            } else {
              emotionStreakRef.current = 0;
            }
            setState((prev) => ({ ...prev, emotion: dominantEmotion }));

            // ── Head pose estimation ──
            // 68-point model: right eye 36-41, left eye 42-47, nose tip 30
            const rightEyePts = positions.slice(36, 42);
            const leftEyePts = positions.slice(42, 48);
            const rEyeX = avg(rightEyePts.map((p) => p.x));
            const rEyeY = avg(rightEyePts.map((p) => p.y));
            const lEyeX = avg(leftEyePts.map((p) => p.x));
            const lEyeY = avg(leftEyePts.map((p) => p.y));

            const noseTip = positions[30];
            const eyeMidX = (rEyeX + lEyeX) / 2;
            const eyeMidY = (rEyeY + lEyeY) / 2;

            // Eye distance is a good face-width proxy
            const eyeDist = Math.sqrt(
              Math.pow(lEyeX - rEyeX, 2) + Math.pow(lEyeY - rEyeY, 2)
            );
            const faceWidth = eyeDist * 2.5;
            const faceHeight = eyeDist * 2;

            // Yaw: nose horizontal offset from eye midpoint, normalised
            const yaw = faceWidth > 0 ? (noseTip.x - eyeMidX) / faceWidth : 0;

            // Pitch: nose vertical offset from expected position (30% below eyes)
            const expectedNoseY = eyeMidY + faceHeight * 0.3;
            const pitch =
              faceHeight > 0 ? (noseTip.y - expectedNoseY) / faceHeight : 0;

            // Roll: angle of the eye line
            const roll =
              Math.atan2(lEyeY - rEyeY, lEyeX - rEyeX) * (180 / Math.PI);

            const headAligned =
              Math.abs(yaw) < 0.25 &&
              Math.abs(pitch) < 0.25 &&
              Math.abs(roll) < 15;

            const headPose = {
              pitch: Math.round(pitch * 100) / 100,
              yaw: Math.round(yaw * 100) / 100,
              roll: Math.round(roll * 10) / 10,
            };

            // ── Gaze estimation (head-pose proxy) ──
            // Significant yaw/pitch means candidate is looking away
            const gazeAway =
              Math.abs(yaw) > 0.3 || Math.abs(pitch) > 0.3;

            if (gazeAway) {
              gazeStreakRef.current += 1;
              if (gazeStreakRef.current >= 2) {
                queueEvent("eye_off_screen", { yaw, pitch });
                gazeStreakRef.current = 0;
              }
            } else {
              gazeStreakRef.current = 0;
            }

            if (!headAligned) {
              headStreakRef.current += 1;
              if (headStreakRef.current >= 2) {
                queueEvent("head_misaligned", {
                  yaw,
                  pitch,
                  roll,
                });
                headStreakRef.current = 0;
              }
            } else {
              headStreakRef.current = 0;
            }

            // ── Blink detection (Eye Aspect Ratio) ──
            // 68-point model: right eye 36-41, left eye 42-47
            // EAR = (||p1-p5|| + ||p2-p4||) / (2 * ||p0-p3||)
            const earRight =
              (dist(positions[37], positions[41]) + dist(positions[38], positions[40])) /
              (2 * dist(positions[36], positions[39]));
            const earLeft =
              (dist(positions[43], positions[47]) + dist(positions[44], positions[46])) /
              (2 * dist(positions[42], positions[45]));
            const ear = (earRight + earLeft) / 2;
            const BLINK_EAR_THRESHOLD = 0.21;
            if (ear < BLINK_EAR_THRESHOLD) {
              isBlinkingRef.current = true;
            } else {
              if (isBlinkingRef.current) {
                // Rising edge: blink just completed
                lastBlinkTimeRef.current = Date.now();
              }
              isBlinkingRef.current = false;
            }

            // ── Face micro-movement tracking ──
            faceCentroidsRef.current.push({ x: noseTip.x, y: noseTip.y });
            if (faceCentroidsRef.current.length > 10) {
              faceCentroidsRef.current.shift();
            }

            // ── Liveness / deepfake check ──
            const NO_BLINK_MS = 45_000;
            const timeSinceBlink = Date.now() - lastBlinkTimeRef.current;
            const noBlink = timeSinceBlink > NO_BLINK_MS;

            let staticFace = false;
            if (faceCentroidsRef.current.length >= 10) {
              const xs = faceCentroidsRef.current.map((c) => c.x);
              const ys = faceCentroidsRef.current.map((c) => c.y);
              staticFace =
                Math.max(...xs) - Math.min(...xs) < 2 &&
                Math.max(...ys) - Math.min(...ys) < 2;
            }

            const livenessOk = !(noBlink && staticFace);
            if (noBlink && staticFace) {
              deepfakeStreakRef.current += 1;
              if (deepfakeStreakRef.current >= 1) {
                queueEvent("deepfake_detected", {
                  reason: "no_blink_static_face",
                  timeSinceBlinkMs: Math.round(timeSinceBlink),
                });
                // Reset so we don't fire every cycle
                lastBlinkTimeRef.current = Date.now();
                faceCentroidsRef.current = [];
                deepfakeStreakRef.current = 0;
              }
            } else {
              deepfakeStreakRef.current = 0;
            }

            setState((prev) => ({
              ...prev,
              gazeAway,
              headAligned,
              headPose,
              livenessOk,
            }));
          } catch {
            // Ignore per-frame errors
          }
        }, 5000); // Run every 5 s — slower than main face check
      } catch {
        // face-api.js unavailable — skip advanced analysis silently
      }
    }

    initAdvancedAnalysis();

    return () => {
      cancelled = true;
      if (advancedTimerRef.current) clearInterval(advancedTimerRef.current);
    };
  }, [enabled, queueEvent]);

  // ── Phase 4: Object & phone detection (COCO-SSD) ──
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    // COCO classes to flag — kept deliberately narrow to avoid false positives
    const PHONE_CLASS = "cell phone";
    const SUSPICIOUS_CLASSES = new Set(["book"]);

    async function initObjectDetection() {
      // Wait for webcam + Phase 1 to settle
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (cancelled) return;

      try {
        // Ensure TF.js is ready before coco-ssd loads (reuses same promise)
        await ensureTfjsReady();
        const cocoSsd = await import("@tensorflow-models/coco-ssd");
        if (cancelled) return;
        const model = await cocoSsd.load();
        if (cancelled) return;

        cocoTimerRef.current = setInterval(async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const predictions = await model.detect(videoRef.current);

            // ── Phone detection ──
            const phonePred = predictions.find(
              (p) => p.class === PHONE_CLASS && p.score > 0.5
            );
            if (phonePred) {
              phoneStreakRef.current += 1;
              if (phoneStreakRef.current >= 2) {
                queueEvent("phone_detected", {
                  confidence: Math.round(phonePred.score * 100),
                });
                phoneStreakRef.current = 0;
                setState((prev) => ({ ...prev, phoneDetected: true }));
                setTimeout(() => setState((prev) => ({ ...prev, phoneDetected: false })), 6000);
              }
            } else {
              phoneStreakRef.current = 0;
            }

            // ── Suspicious object detection ──
            const suspiciousPreds = predictions.filter(
              (p) => SUSPICIOUS_CLASSES.has(p.class) && p.score > 0.65
            );
            if (suspiciousPreds.length > 0) {
              objectStreakRef.current += 1;
              if (objectStreakRef.current >= 2) {
                queueEvent("object_detected", {
                  objects: suspiciousPreds.map((p) => p.class),
                });
                objectStreakRef.current = 0;
                setState((prev) => ({ ...prev, objectDetected: true }));
                setTimeout(() => setState((prev) => ({ ...prev, objectDetected: false })), 6000);
              }
            } else {
              objectStreakRef.current = 0;
            }
          } catch {
            // Per-frame errors — ignore
          }
        }, 4000); // 4-second interval — less frequent than face check
      } catch {
        // COCO-SSD unavailable — skip Phase 4 silently
      }
    }

    initObjectDetection();

    return () => {
      cancelled = true;
      if (cocoTimerRef.current) clearInterval(cocoTimerRef.current);
    };
  }, [enabled, queueEvent]);

  // ── Chrome Extension handshake ──
  // Posts THIRAM_LOCKDOWN_QUERY; extension replies with THIRAM_LOCKDOWN_ACK.
  // If no reply within 10s, we record extension_not_present (non-blocking).
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let ackReceived = false;

    const handler = (e: MessageEvent) => {
      if (e.source !== window) return;
      if (e.data?.type === "THIRAM_LOCKDOWN_ACK") {
        ackReceived = true;
        queueEvent("extension_connected", { version: e.data.version ?? "unknown" });
      }
    };

    window.addEventListener("message", handler);
    window.postMessage({ type: "THIRAM_LOCKDOWN_QUERY" }, "*");

    const timeout = setTimeout(() => {
      if (!ackReceived) queueEvent("extension_not_present", {});
    }, 10000);

    return () => {
      window.removeEventListener("message", handler);
      clearTimeout(timeout);
    };
  }, [enabled, queueEvent]);

  // ── Desktop (Electron) Native Proctoring Integration ──
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const isDesktopApp = !!(window as any).electronAPI;
    if (!isDesktopApp) return;

    const electron = (window as any).electronAPI;

    // Set proctoring state active
    setState((prev) => ({ ...prev, isActive: true }));

    // 1. Process scanning loop (every 4 seconds)
    const procInterval = setInterval(async () => {
      try {
        const violations = await electron.scanProcesses();
        if (violations.length > 0) {
          queueEvent("unauthorized_app_running", { apps: violations });
        }
      } catch (err) {
        // Suppress errors
      }
    }, 4000);

    // 2. Secondary display checking loop (every 5 seconds)
    const displayInterval = setInterval(async () => {
      try {
        const displays = await electron.getDisplays();
        if (displays.length > 1) {
          queueEvent("multi_monitor_detected", { count: displays.length });
        }
      } catch (err) {
        // Suppress errors
      }
    }, 5000);

    // 3. Focus change listener
    electron.onFocusChanged((isFocused: boolean) => {
      if (!isFocused) {
        queueEvent("desktop_window_unfocused", { timestamp: Date.now() });
      } else {
        queueEvent("desktop_window_focused", { timestamp: Date.now() });
      }
    });

    return () => {
      clearInterval(procInterval);
      clearInterval(displayInterval);
    };
  }, [enabled, queueEvent]);

  // ── Batch send timer ──
  useEffect(() => {
    if (!enabled) return;
    batchTimerRef.current = setInterval(flushEvents, batchInterval);
    return () => {
      if (batchTimerRef.current) clearInterval(batchTimerRef.current);
      // Flush remaining events on unmount
      flushEvents();
    };
  }, [enabled, batchInterval, flushEvents]);

  // ── Enter fullscreen helper ──
  const requestFullscreen = useCallback(() => {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  // ── Cleanup ──
  const stopProctoring = useCallback(() => {
    if (faceTimerRef.current) clearInterval(faceTimerRef.current);
    if (batchTimerRef.current) clearInterval(batchTimerRef.current);
    if (devToolsTimerRef.current) clearInterval(devToolsTimerRef.current);
    if (advancedTimerRef.current) clearInterval(advancedTimerRef.current);
    if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
    if (cocoTimerRef.current) clearInterval(cocoTimerRef.current);
    keystrokeTimestamps.current = [];
    gazeStreakRef.current = 0;
    headStreakRef.current = 0;
    emotionStreakRef.current = 0;
    faceOccludedStreakRef.current = 0;
    voiceStreakRef.current = 0;
    phoneStreakRef.current = 0;
    objectStreakRef.current = 0;
    deepfakeStreakRef.current = 0;
    faceCentroidsRef.current = [];
    lastBlinkTimeRef.current = Date.now();
    isBlinkingRef.current = false;
    voiceBaselineRef.current = null;
    voiceSamplesRef.current = [];
    flushEvents();
    if (videoRef.current) {
      const stream = videoRef.current.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
    }
    setState((prev) => ({ ...prev, isActive: false, webcamStream: null }));
  }, [flushEvents]);

  return {
    ...state,
    requestFullscreen,
    stopProctoring,
    queueEvent,
    flushEvents,
  };
}
