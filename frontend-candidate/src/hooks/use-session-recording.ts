'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

export interface RecordingState {
  isRecording: boolean;
  isPaused: boolean;
  duration: number;
  chunkCount: number;
  uploadedChunks: number;
  error: string | null;
  recordingId: string | null;
}

async function uploadChunkWithRetry(
  url: string,
  formData: FormData,
  token: string,
  maxRetries = 3
): Promise<void> {
  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return;
    } catch (err) {
      attempt++;
      if (attempt >= maxRetries) throw err;
      // Exponential backoff: 1s, 2s, 4s
      await new Promise((resolve) => setTimeout(resolve, 1000 * Math.pow(2, attempt - 1)));
    }
  }
}

export function useSessionRecording(options: {
  sessionId: string;
  apiToken: string;
  apiBase: string;
  chunkDuration?: number;
  onError?: (error: string) => void;
}) {
  const { sessionId, apiToken, apiBase, chunkDuration = 30000, onError } = options;

  const [state, setState] = useState<RecordingState>({
    isRecording: false,
    isPaused: false,
    duration: 0,
    chunkCount: 0,
    uploadedChunks: 0,
    error: null,
    recordingId: null,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingIdRef = useRef<string | null>(null);
  const chunkIndexRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingUploadsRef = useRef<Promise<void>[]>([]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  const uploadChunk = useCallback(
    async (blob: Blob, index: number) => {
      const recordingId = recordingIdRef.current;
      if (!recordingId) return;

      const formData = new FormData();
      formData.append('recordingId', recordingId);
      formData.append('chunkIndex', String(index));
      formData.append('total', '0'); // unknown at recording time
      formData.append('file', blob);

      try {
        await uploadChunkWithRetry(
          `${apiBase}/recordings/upload/chunk`,
          formData,
          apiToken,
          3
        );
        setState((prev) => ({
          ...prev,
          uploadedChunks: prev.uploadedChunks + 1,
        }));
      } catch (err: any) {
        const message = err?.message ?? 'Chunk upload failed';
        setState((prev) => ({ ...prev, error: message }));
        if (onError) onError(message);
      }
    },
    [apiBase, apiToken, onError]
  );

  const startRecording = useCallback(
    async (stream: MediaStream) => {
      try {
        // Initialize recording on server
        const res = await fetch(`${apiBase}/recordings/upload/init`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            sessionId,
            sessionType: 'session',
            totalChunks: 0,
            mimeType: 'video/webm',
          }),
        });

        if (!res.ok) {
          throw new Error(`Failed to init recording: ${res.status}`);
        }

        const { recordingId } = await res.json();
        recordingIdRef.current = recordingId;
        chunkIndexRef.current = 0;
        pendingUploadsRef.current = [];

        setState((prev) => ({
          ...prev,
          isRecording: true,
          isPaused: false,
          duration: 0,
          chunkCount: 0,
          uploadedChunks: 0,
          error: null,
          recordingId,
        }));

        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';

        const recorder = new MediaRecorder(stream, { mimeType });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            const index = chunkIndexRef.current++;
            setState((prev) => ({ ...prev, chunkCount: prev.chunkCount + 1 }));
            const upload = uploadChunk(e.data, index);
            pendingUploadsRef.current.push(upload);
          }
        };

        recorder.start(chunkDuration);

        // Duration timer
        timerRef.current = setInterval(() => {
          setState((prev) => ({
            ...prev,
            duration: prev.duration + 1,
          }));
        }, 1000);
      } catch (err: any) {
        const message = err?.message ?? 'Failed to start recording';
        setState((prev) => ({ ...prev, error: message }));
        if (onError) onError(message);
      }
    },
    [sessionId, apiToken, apiBase, chunkDuration, uploadChunk, onError]
  );

  const stopRecording = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    clearTimer();

    if (!recorder || recorder.state === 'inactive') {
      return;
    }

    return new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        // Wait for all pending chunk uploads
        await Promise.allSettled(pendingUploadsRef.current);

        const recordingId = recordingIdRef.current;
        if (recordingId) {
          try {
            await fetch(`${apiBase}/recordings/upload/finalize`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiToken}`,
              },
              body: JSON.stringify({ recordingId }),
            });
          } catch (err: any) {
            const message = err?.message ?? 'Finalize failed';
            setState((prev) => ({ ...prev, error: message }));
            if (onError) onError(message);
          }
        }

        setState((prev) => ({ ...prev, isRecording: false, isPaused: false }));
        resolve();
      };

      recorder.stop();
    });
  }, [apiBase, apiToken, clearTimer, onError]);

  const pauseRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      recorder.pause();
      clearTimer();
      setState((prev) => ({ ...prev, isPaused: true }));
    }
  }, [clearTimer]);

  const resumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'paused') {
      recorder.resume();
      // Restart duration timer
      timerRef.current = setInterval(() => {
        setState((prev) => ({ ...prev, duration: prev.duration + 1 }));
      }, 1000);
      setState((prev) => ({ ...prev, isPaused: false }));
    }
  }, []);

  return {
    state,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
  };
}
