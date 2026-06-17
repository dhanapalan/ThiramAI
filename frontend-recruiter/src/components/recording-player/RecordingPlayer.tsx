'use client';

import React, { useRef, useState, useCallback, useEffect } from 'react';

interface FlagTimestamp {
  timestamp: number;
  type: string;
  severity: 'low' | 'medium' | 'high';
  label: string;
}

interface RecordingPlayerProps {
  recordingId: string;
  streamUrl: string;
  flagTimestamps: FlagTimestamp[];
  onFlagClick?: (timestamp: number) => void;
}

const SEVERITY_COLORS: Record<FlagTimestamp['severity'], string> = {
  low: '#facc15',      // yellow-400
  medium: '#f97316',   // orange-500
  high: '#ef4444',     // red-500
};

const SEVERITY_BG: Record<FlagTimestamp['severity'], string> = {
  low: 'bg-yellow-900/40 border-yellow-700/60 text-yellow-200',
  medium: 'bg-orange-900/40 border-orange-700/60 text-orange-200',
  high: 'bg-red-900/40 border-red-700/60 text-red-200',
};

const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function RecordingPlayer({
  recordingId,
  streamUrl,
  flagTimestamps,
  onFlagClick,
}: RecordingPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hoveredFlag, setHoveredFlag] = useState<FlagTimestamp | null>(null);
  const [tooltipX, setTooltipX] = useState(0);

  // Sync video events
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onLoaded = () => setDuration(video.duration || 0);
    const onTimeUpdate = () => setCurrentTime(video.currentTime);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);

    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
    };
  }, []);

  const seekTo = useCallback((timestamp: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(timestamp, video.duration || 0));
    onFlagClick?.(timestamp);
  }, [onFlagClick]);

  const handleProgressClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const bar = progressBarRef.current;
    const video = videoRef.current;
    if (!bar || !video || !duration) return;

    const rect = bar.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    video.currentTime = ratio * duration;
  }, [duration]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      video.play();
    } else {
      video.pause();
    }
  }, []);

  const handleSpeedChange = useCallback((speed: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
    setPlaybackSpeed(speed);
  }, []);

  const handleDownload = useCallback(() => {
    const a = document.createElement('a');
    a.href = streamUrl;
    a.download = `recording-${recordingId}.webm`;
    a.click();
  }, [streamUrl, recordingId]);

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="flex gap-4 bg-gray-900 rounded-2xl overflow-hidden border border-gray-700 shadow-2xl">
      {/* ── Left: Video + controls ──────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Video */}
        <div className="relative bg-black aspect-video">
          <video
            ref={videoRef}
            src={streamUrl}
            className="w-full h-full object-contain"
            preload="metadata"
          />

          {/* Play overlay */}
          {!isPlaying && (
            <button
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors group"
              aria-label="Play recording"
            >
              <div className="w-16 h-16 rounded-full bg-white/20 group-hover:bg-white/30 flex items-center justify-center transition-colors">
                <svg className="w-8 h-8 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </div>
            </button>
          )}
        </div>

        {/* Custom progress bar + flag markers */}
        <div className="px-4 pt-3 pb-1">
          <div
            ref={progressBarRef}
            onClick={handleProgressClick}
            className="relative w-full h-2 bg-gray-700 rounded-full cursor-pointer group"
          >
            {/* Playback fill */}
            <div
              className="absolute left-0 top-0 h-full bg-indigo-500 rounded-full pointer-events-none"
              style={{ width: `${progressPercent}%` }}
            />

            {/* Flag markers */}
            {duration > 0 &&
              flagTimestamps.map((flag, idx) => {
                const left = (flag.timestamp / duration) * 100;
                return (
                  <button
                    key={`${flag.timestamp}-${idx}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(flag.timestamp);
                    }}
                    onMouseEnter={(e) => {
                      const bar = progressBarRef.current;
                      if (bar) {
                        const rect = bar.getBoundingClientRect();
                        setTooltipX(e.clientX - rect.left);
                      }
                      setHoveredFlag(flag);
                    }}
                    onMouseLeave={() => setHoveredFlag(null)}
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-gray-900 hover:scale-125 transition-transform z-10"
                    style={{
                      left: `${left}%`,
                      marginLeft: '-6px',
                      backgroundColor: SEVERITY_COLORS[flag.severity],
                    }}
                    aria-label={`Flag: ${flag.label} at ${formatTime(flag.timestamp)}`}
                  />
                );
              })}

            {/* Tooltip */}
            {hoveredFlag && (
              <div
                className="absolute bottom-5 z-20 pointer-events-none"
                style={{ left: tooltipX, transform: 'translateX(-50%)' }}
              >
                <div className="bg-gray-800 border border-gray-600 text-white text-xs rounded-lg px-2 py-1 whitespace-nowrap shadow-lg">
                  <div className="font-semibold">{hoveredFlag.label}</div>
                  <div className="text-gray-400">{formatTime(hoveredFlag.timestamp)}</div>
                </div>
              </div>
            )}
          </div>

          {/* Time labels */}
          <div className="flex justify-between mt-1 text-xs text-gray-500 select-none">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Controls row */}
        <div className="flex items-center gap-3 px-4 py-3 border-t border-gray-800">
          {/* Play/Pause */}
          <button
            onClick={togglePlay}
            className="text-white hover:text-indigo-400 transition-colors"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          {/* Playback speed */}
          <div className="flex items-center gap-1 ml-2">
            <span className="text-gray-500 text-xs mr-1">Speed</span>
            {PLAYBACK_SPEEDS.map((speed) => (
              <button
                key={speed}
                onClick={() => handleSpeedChange(speed)}
                className={`text-xs px-2 py-1 rounded-md transition-colors ${
                  playbackSpeed === speed
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-400 hover:text-white hover:bg-gray-700'
                }`}
              >
                {speed}x
              </button>
            ))}
          </div>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Download */}
          <button
            onClick={handleDownload}
            className="flex items-center gap-1.5 text-gray-400 hover:text-white text-sm transition-colors"
            aria-label="Download recording"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Download
          </button>
        </div>
      </div>

      {/* ── Right: Flag list panel ──────────────────────────────────────── */}
      {flagTimestamps.length > 0 && (
        <div className="w-72 flex-shrink-0 border-l border-gray-800 flex flex-col">
          <div className="px-4 py-3 border-b border-gray-800">
            <h3 className="text-white font-semibold text-sm">
              Flags
              <span className="ml-2 text-xs bg-gray-700 text-gray-300 px-2 py-0.5 rounded-full">
                {flagTimestamps.length}
              </span>
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-gray-800">
            {flagTimestamps.map((flag, idx) => (
              <button
                key={`panel-${flag.timestamp}-${idx}`}
                onClick={() => seekTo(flag.timestamp)}
                className={`w-full text-left px-4 py-3 hover:bg-gray-800 transition-colors group`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className="mt-1 flex-shrink-0 w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: SEVERITY_COLORS[flag.severity] }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-white truncate group-hover:text-indigo-400 transition-colors">
                      {flag.label}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-gray-500 font-mono">
                        {formatTime(flag.timestamp)}
                      </span>
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded border capitalize ${SEVERITY_BG[flag.severity]}`}
                      >
                        {flag.severity}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{flag.type}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default RecordingPlayer;
