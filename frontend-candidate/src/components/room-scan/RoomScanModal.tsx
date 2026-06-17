'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ScanProgress } from './ScanProgress';
import { useRoomScan, ScanResult, RoomScanPhase } from '@/hooks/use-room-scan';

interface RoomScanModalProps {
  sessionId: string;
  apiToken: string;
  apiBase: string;
  webcamStream: MediaStream | null;
  required?: boolean;
  onComplete: (result: ScanResult) => void;
  onSkip?: () => void;
}

const MAX_RETAKES = 3;

export function RoomScanModal({
  sessionId,
  apiToken,
  apiBase,
  webcamStream,
  required = true,
  onComplete,
  onSkip,
}: RoomScanModalProps) {
  const [retakeCount, setRetakeCount] = useState(0);
  const [stopDisabled, setStopDisabled] = useState(true);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);

  const { state, startScan, stopScan, retake, skipScan, initSetup } = useRoomScan({
    sessionId,
    apiToken,
    apiBase,
    maxDuration: 60,
    onComplete,
  });

  const { phase, countdown, coveragePercent, detectedObjects, result, error, previewUrl } = state;

  // Transition idle -> setup on mount
  useEffect(() => {
    if (phase === 'idle') {
      initSetup();
    }
  }, [phase, initSetup]);

  // Attach stream to live preview video
  useEffect(() => {
    if (liveVideoRef.current && webcamStream && phase === 'scanning') {
      liveVideoRef.current.srcObject = webcamStream;
      liveVideoRef.current.play().catch(() => {});
    }
  }, [webcamStream, phase]);

  // Enable stop button after 10 seconds of scanning
  useEffect(() => {
    if (phase === 'scanning') {
      setStopDisabled(true);
      const t = setTimeout(() => setStopDisabled(false), 10000);
      return () => clearTimeout(t);
    }
  }, [phase]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const handleBeginScan = () => {
    if (!webcamStream) return;
    startScan(webcamStream);
  };

  const handleRetake = () => {
    setRetakeCount((c) => c + 1);
    retake();
  };

  const handleSkip = () => {
    if (!required) {
      skipScan();
      onSkip?.();
    }
  };

  const handleContinue = () => {
    if (result) {
      onComplete(result);
    }
  };

  // ── Phase: setup ──────────────────────────────────────────────────────────
  if (phase === 'idle' || phase === 'setup') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-8 max-w-md w-full mx-4 shadow-2xl border border-gray-700">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-20 h-20 rounded-full bg-indigo-600/20 flex items-center justify-center animate-pulse">
                <svg
                  className="w-10 h-10 text-indigo-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"
                  />
                </svg>
              </div>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white text-center mb-2">360° Room Scan</h2>
          <p className="text-gray-400 text-center mb-6">
            Pan your camera slowly to show your entire environment. This takes about 60 seconds.
          </p>

          <ul className="space-y-3 mb-8">
            {[
              'Clear your desk of any papers or books',
              'Ensure no phone is visible on camera',
              'Make sure you are alone in the room',
              'Pan the camera slowly in a full circle',
            ].map((item) => (
              <li key={item} className="flex items-start gap-3">
                <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-indigo-600/30 flex items-center justify-center">
                  <svg className="w-3 h-3 text-indigo-400" viewBox="0 0 12 12" fill="currentColor">
                    <path d="M10 3L5 8.5 2 5.5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="text-gray-300 text-sm">{item}</span>
              </li>
            ))}
          </ul>

          <div className="flex gap-3">
            <button
              onClick={handleBeginScan}
              disabled={!webcamStream}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white font-semibold py-3 px-6 rounded-xl transition-colors"
            >
              {webcamStream ? 'Begin Scan' : 'Camera not ready...'}
            </button>
            {!required && (
              <button
                onClick={handleSkip}
                className="px-4 py-3 text-gray-400 hover:text-white border border-gray-700 hover:border-gray-500 rounded-xl transition-colors text-sm"
              >
                Skip
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Phase: scanning ───────────────────────────────────────────────────────
  if (phase === 'scanning') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90">
        <div className="bg-gray-900 rounded-2xl overflow-hidden max-w-2xl w-full mx-4 shadow-2xl border border-gray-700">
          {/* Video preview */}
          <div className="relative bg-black aspect-video">
            <video
              ref={liveVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {/* Panning arrows overlay */}
            <div className="absolute inset-0 flex items-center justify-between px-6 pointer-events-none">
              <div className="text-white/60 text-4xl animate-bounce-x">
                <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </div>
              <div className="text-white/60 text-4xl animate-bounce-x-reverse">
                <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </div>
            {/* Timer badge */}
            <div className="absolute top-3 right-3 bg-black/70 text-white text-sm font-mono px-3 py-1 rounded-full">
              {formatCountdown(countdown)} remaining
            </div>
          </div>

          <div className="p-6">
            <div className="flex items-start gap-6">
              {/* Coverage arc */}
              <ScanProgress
                percent={coveragePercent}
                size={100}
                label="Coverage"
                color="#6366f1"
              />

              <div className="flex-1 min-w-0">
                <p className="text-gray-400 text-sm mb-3">Pan slowly in a full circle around your room.</p>

                {/* Detected objects */}
                {detectedObjects.length > 0 && (
                  <div className="mb-4">
                    <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">Detected</p>
                    <div className="flex flex-wrap gap-2">
                      {detectedObjects.map((obj) => (
                        <span
                          key={obj}
                          className={`text-xs px-2 py-1 rounded-full ${
                            obj === 'cell phone'
                              ? 'bg-red-900/50 text-red-300 border border-red-700'
                              : 'bg-gray-800 text-gray-300 border border-gray-700'
                          }`}
                        >
                          {obj}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  onClick={stopScan}
                  disabled={stopDisabled}
                  className="mt-2 bg-red-700 hover:bg-red-600 disabled:bg-gray-700 disabled:cursor-not-allowed text-white font-semibold py-2 px-6 rounded-xl transition-colors text-sm"
                >
                  {stopDisabled ? 'Stop Scan (hold on...)' : 'Stop Scan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Phase: processing ─────────────────────────────────────────────────────
  if (phase === 'processing') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-10 max-w-sm w-full mx-4 text-center shadow-2xl border border-gray-700">
          <div className="flex justify-center mb-4">
            <div className="w-14 h-14 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          </div>
          <p className="text-white font-semibold text-lg">Analyzing your environment...</p>
          <p className="text-gray-500 text-sm mt-2">Checking for prohibited objects</p>
        </div>
      </div>
    );
  }

  // ── Phase: uploading ──────────────────────────────────────────────────────
  if (phase === 'uploading') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-10 max-w-sm w-full mx-4 text-center shadow-2xl border border-gray-700">
          <p className="text-white font-semibold text-lg mb-4">Uploading scan...</p>
          <div className="w-full bg-gray-800 rounded-full h-2 overflow-hidden">
            <div className="bg-indigo-600 h-2 rounded-full animate-pulse w-2/3" />
          </div>
          <p className="text-gray-500 text-sm mt-3">Please keep this window open</p>
        </div>
      </div>
    );
  }

  // ── Phase: approved ───────────────────────────────────────────────────────
  if (phase === 'approved') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-8 max-w-md w-full mx-4 shadow-2xl border border-gray-700">
          <div className="flex justify-center mb-5">
            <div className="w-16 h-16 rounded-full bg-green-600/20 flex items-center justify-center">
              <svg className="w-9 h-9 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white text-center mb-1">Room scan approved</h2>
          <p className="text-gray-400 text-center text-sm mb-6">Your environment has been verified.</p>

          {result && (
            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="bg-gray-800 rounded-xl p-4 text-center">
                <p className="text-2xl font-bold text-white">{Math.round(result.coveragePercent)}%</p>
                <p className="text-gray-500 text-xs mt-1">Coverage</p>
              </div>
              <div className="bg-gray-800 rounded-xl p-4 text-center">
                <p className="text-2xl font-bold text-white">{result.duration}s</p>
                <p className="text-gray-500 text-xs mt-1">Duration</p>
              </div>
            </div>
          )}

          <button
            onClick={handleContinue}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
          >
            Continue to Interview
          </button>
        </div>
      </div>
    );
  }

  // ── Phase: flagged ────────────────────────────────────────────────────────
  if (phase === 'flagged') {
    const canRetake = retakeCount < MAX_RETAKES;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-8 max-w-md w-full mx-4 shadow-2xl border border-yellow-700/50">
          <div className="flex justify-center mb-5">
            <div className="w-16 h-16 rounded-full bg-yellow-600/20 flex items-center justify-center">
              <svg className="w-9 h-9 text-yellow-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
          </div>

          <h2 className="text-xl font-bold text-white text-center mb-1">Scan flagged</h2>
          <p className="text-gray-400 text-center text-sm mb-4">
            Issues were detected. Retake {retakeCount}/{MAX_RETAKES} used.
          </p>

          {result?.flags && result.flags.length > 0 && (
            <ul className="mb-6 space-y-2">
              {result.flags.map((flag) => (
                <li
                  key={flag}
                  className="flex items-center gap-2 bg-yellow-900/20 border border-yellow-700/40 rounded-lg px-4 py-2"
                >
                  <span className="w-2 h-2 rounded-full bg-yellow-400 flex-shrink-0" />
                  <span className="text-yellow-200 text-sm">{flag}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-3">
            {canRetake ? (
              <button
                onClick={handleRetake}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
              >
                Retake Scan
              </button>
            ) : (
              <button
                onClick={handleContinue}
                className="w-full bg-yellow-700 hover:bg-yellow-600 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
              >
                Request Manual Review
              </button>
            )}

            {!required && (
              <button
                onClick={handleSkip}
                className="w-full text-gray-500 hover:text-gray-300 text-sm py-2 transition-colors"
              >
                Skip scan
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Phase: failed ─────────────────────────────────────────────────────────
  if (phase === 'failed') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
        <div className="bg-gray-900 rounded-2xl p-8 max-w-md w-full mx-4 shadow-2xl border border-red-700/50">
          <div className="flex justify-center mb-5">
            <div className="w-16 h-16 rounded-full bg-red-600/20 flex items-center justify-center">
              <svg className="w-9 h-9 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>
          </div>

          <h2 className="text-xl font-bold text-white text-center mb-2">Something went wrong</h2>
          {error && <p className="text-red-400 text-center text-sm mb-6">{error}</p>}

          <button
            onClick={handleRetake}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export default RoomScanModal;
