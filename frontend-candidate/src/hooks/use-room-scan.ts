'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

export type RoomScanPhase =
  | 'idle'
  | 'setup'
  | 'scanning'
  | 'processing'
  | 'uploading'
  | 'approved'
  | 'flagged'
  | 'failed';

export interface ScanResult {
  approved: boolean;
  coveragePercent: number;
  duration: number;
  detectedObjects: string[];
  flags: string[];
  recordingId?: string;
}

export interface RoomScanState {
  phase: RoomScanPhase;
  countdown: number;
  coveragePercent: number;
  detectedObjects: string[];
  result: ScanResult | null;
  error: string | null;
  previewUrl: string | null;
}

// TF.js singleton — share with use-proctoring
let _tfjsReady: Promise<void> | null = null;
function ensureTfjsReady(): Promise<void> {
  if (!_tfjsReady) {
    _tfjsReady = import('@tensorflow/tfjs').then(async (tf) => {
      await tf.ready();
    });
  }
  return _tfjsReady;
}

export function useRoomScan(options: {
  sessionId: string;
  apiToken: string;
  apiBase: string;
  maxDuration?: number;
  onComplete?: (result: ScanResult) => void;
  onError?: (error: string) => void;
}) {
  const { sessionId, apiToken, apiBase, maxDuration = 60, onError } = options;

  const [state, setState] = useState<RoomScanState>({
    phase: 'idle',
    countdown: maxDuration,
    coveragePercent: 0,
    detectedObjects: [],
    result: null,
    error: null,
    previewUrl: null,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const detectionIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef<number>(0);
  const detectedObjectsRef = useRef<Set<string>>(new Set());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cocoModelRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Keep latest options in a ref to avoid stale closures in recorder callbacks
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; }, [options]);

  const clearTimers = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (detectionIntervalRef.current) { clearInterval(detectionIntervalRef.current); detectionIntervalRef.current = null; }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      setState((prev) => {
        if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return prev;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadCocoModel = useCallback(async () => {
    if (cocoModelRef.current) return cocoModelRef.current;
    await ensureTfjsReady();
    const cocoSsd = await import('@tensorflow-models/coco-ssd');
    cocoModelRef.current = await cocoSsd.load();
    return cocoModelRef.current;
  }, []);

  const grabFrameAndDetect = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    try {
      const model = await loadCocoModel();
      const predictions: Array<{ class: string; score: number }> = await model.detect(canvas);
      predictions.forEach((p) => {
        if (p.score > 0.5) detectedObjectsRef.current.add(p.class);
      });
      setState((prev) => ({ ...prev, detectedObjects: Array.from(detectedObjectsRef.current) }));
    } catch {
      // silently ignore detection errors
    }
  }, [loadCocoModel]);

  // Upload blob to recording service, transition phase when done
  const uploadBlob = useCallback(async (blob: Blob, result: ScanResult) => {
    const { sessionId: sid, apiToken: tok, apiBase: base, onError: errCb } = optionsRef.current;
    if (!sid || !tok) {
      setState((prev) => ({
        ...prev,
        phase: result.flags.length === 0 ? 'approved' : 'flagged',
      }));
      return;
    }

    try {
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` };

      const initRes = await fetch(`${base}/recordings/upload/init`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: sid,
          sessionType: 'room_scan',
          mimeType: 'video/webm',
          totalChunks: Math.ceil(blob.size / (1024 * 1024)),
        }),
      });
      if (!initRes.ok) throw new Error(`Init upload failed: ${initRes.status}`);
      const { recordingId } = await initRes.json();

      const CHUNK_SIZE = 1024 * 1024;
      const totalChunks = Math.ceil(blob.size / CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, blob.size);
        const formData = new FormData();
        formData.append('recordingId', recordingId);
        formData.append('chunkIndex', String(i));
        formData.append('total', String(totalChunks));
        formData.append('file', blob.slice(start, end));
        const chunkRes = await fetch(`${base}/recordings/upload/chunk`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
          body: formData,
        });
        if (!chunkRes.ok) throw new Error(`Chunk ${i} failed: ${chunkRes.status}`);
      }

      await fetch(`${base}/recordings/upload/finalize`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ recordingId }),
      });

      setState((prev) => ({
        ...prev,
        phase: result.flags.length === 0 ? 'approved' : 'flagged',
        result: prev.result ? { ...prev.result, recordingId } : prev.result,
      }));
    } catch (err: any) {
      // Upload failure is non-blocking — candidate can still proceed
      const msg = err?.message ?? 'Upload failed';
      if (errCb) errCb(msg);
      setState((prev) => ({
        ...prev,
        phase: result.flags.length === 0 ? 'approved' : 'flagged',
        error: msg,
      }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startScan = useCallback(
    async (webcamStream: MediaStream) => {
      streamRef.current = webcamStream;
      elapsedRef.current = 0;
      detectedObjectsRef.current = new Set();
      chunksRef.current = [];

      if (!videoRef.current) {
        videoRef.current = document.createElement('video');
        videoRef.current.muted = true;
        videoRef.current.playsInline = true;
      }
      if (!canvasRef.current) {
        canvasRef.current = document.createElement('canvas');
      }
      videoRef.current.srcObject = webcamStream;
      await videoRef.current.play().catch(() => {});

      setState((prev) => ({
        ...prev,
        phase: 'scanning',
        countdown: maxDuration,
        coveragePercent: 0,
        detectedObjects: [],
        result: null,
        error: null,
        previewUrl: null,
      }));

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(webcamStream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const elapsed = elapsedRef.current;
        const detectedObjects = Array.from(detectedObjectsRef.current);
        const flags: string[] = [];

        if (elapsed < 15) flags.push('Scan too short');
        if (detectedObjects.includes('cell phone')) flags.push('Phone detected');
        const coveragePercent = Math.min(100, Math.round(elapsed * (100 / 60) * 10) / 10);
        if (coveragePercent < 70) flags.push('Insufficient coverage (pan more slowly)');

        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        const previewUrl = URL.createObjectURL(blob);

        const result: ScanResult = {
          approved: flags.length === 0,
          coveragePercent,
          duration: elapsed,
          detectedObjects,
          flags,
        };

        // Show uploading phase first, then transition to approved/flagged after upload
        setState((prev) => ({
          ...prev,
          phase: 'uploading',
          result,
          previewUrl,
          coveragePercent,
          detectedObjects,
        }));

        // Start background upload
        uploadBlob(blob, result);
      };

      recorder.start(1000);

      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        const elapsed = elapsedRef.current;
        const remaining = Math.max(0, maxDuration - elapsed);
        const coverage = Math.min(100, elapsed * (100 / 60));

        setState((prev) => ({
          ...prev,
          countdown: remaining,
          coveragePercent: Math.round(coverage * 10) / 10,
        }));

        if (elapsed >= maxDuration) stopScan();
      }, 1000);

      detectionIntervalRef.current = setInterval(() => { grabFrameAndDetect(); }, 2000);
      setTimeout(() => grabFrameAndDetect(), 500);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [maxDuration, grabFrameAndDetect, uploadBlob]
  );

  const stopScan = useCallback(() => {
    clearTimers();
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    setState((prev) => ({ ...prev, phase: 'processing' }));
    recorder.stop();
  }, [clearTimers]);

  const retake = useCallback(() => {
    clearTimers();
    elapsedRef.current = 0;
    detectedObjectsRef.current = new Set();
    chunksRef.current = [];
    mediaRecorderRef.current = null;

    setState((prev) => {
      if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return {
        phase: 'setup' as RoomScanPhase,
        countdown: maxDuration,
        coveragePercent: 0,
        detectedObjects: [],
        result: null,
        error: null,
        previewUrl: null,
      };
    });
  }, [clearTimers, maxDuration]);

  const skipScan = useCallback(() => {
    clearTimers();
    const result: ScanResult = {
      approved: true,
      coveragePercent: 0,
      duration: 0,
      detectedObjects: [],
      flags: ['Skipped'],
    };
    setState((prev) => ({ ...prev, phase: 'approved', result }));
    optionsRef.current.onComplete?.(result);
  }, [clearTimers]);

  const initSetup = useCallback(() => {
    setState((prev) => ({ ...prev, phase: 'setup' }));
  }, []);

  return {
    state,
    startScan,
    stopScan,
    retake,
    skipScan,
    initSetup,
  };
}
