"use client";

import { useEffect, useRef, useState, useCallback, Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { candidateApi } from "@/lib/api";
import { useCandidateAuth } from "@/lib/auth";
import { useProctoring } from "@/hooks/use-proctoring";
import { useSessionRecording } from "@/hooks/use-session-recording";
import { io, Socket } from "socket.io-client";
import { VoiceInterviewPanel } from "@/components/voice-interview/VoiceInterviewPanel";
import type { InterviewReport } from "@/components/voice-interview/VoiceInterviewPanel";
import { RoomScanModal } from "@/components/room-scan/RoomScanModal";
import type { ScanResult } from "@/hooks/use-room-scan";

interface Participant {
  socketId: string;
  userId?: string;
  displayName: string;
  role: string;
  stream?: MediaStream;
  audio?: boolean;
  video?: boolean;
}

interface SessionInfo {
  id: string;
  interview_id: string;
  room_id: string;
  status: string;
  companyName: string;
  jobTitle: string;
  title: string;
  scheduled_at: string;
  interview_type?: string;
  candidate_id?: string;
  job_id?: string;
  company_id?: string;
  vapiPublicKey?: string | null;
}

const SOCKET_URL = process.env.NEXT_PUBLIC_INTERVIEW_WS_URL || "http://localhost:5001";
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function InterviewRoomInner() {
  const { roomId } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const { candidate, loading } = useCandidateAuth();

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant>>(new Map());
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [voiceReport, setVoiceReport] = useState<InterviewReport | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [roomScanDone, setRoomScanDone] = useState(false);
  const [apiToken, setApiToken] = useState("");

  const isAiVoice = session?.interview_type === "ai_voice" || session?.interview_type === "ai";

  const socketRef = useRef<Socket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const recordingStartedRef = useRef(false);

  // Read auth token from localStorage (client-only)
  useEffect(() => {
    setApiToken(localStorage.getItem("candidate_token") || "");
  }, []);

  useEffect(() => {
    if (loading) return;
    if (candidate !== null) return;
    const storedToken = typeof window !== "undefined" ? localStorage.getItem("candidate_token") : null;
    if (storedToken) return;
    const next = `/interviews/${roomId}${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    router.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [candidate, loading, roomId, token, router]);

  // Proctoring — enabled as soon as the session is loaded.
  const proctoring = useProctoring({
    sessionId: session?.id || "",
    sessionType: "interview",
    enabled: !!session?.id && (isAiVoice ? true : connected),
  });

  // Re-attach the local stream whenever the <video> element is (re)mounted —
  // needed because the standard mode swaps between a "waiting" layout and the
  // grid layout, which remounts the local video element.
  const attachLocalVideo = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el) {
      const stream = isAiVoice ? proctoring.webcamStream : localStream;
      if (stream) el.srcObject = stream;
    }
  }, [isAiVoice, proctoring.webcamStream, localStream]);

  // Session recording — starts after room scan is approved
  const recording = useSessionRecording({
    sessionId: session?.id || "",
    apiToken,
    apiBase: API_BASE,
    chunkDuration: 30000,
    onError: (err) => console.error("[SessionRecording]", err),
  });

  // Load session info
  useEffect(() => {
    candidateApi.get<SessionInfo>(`/candidate/interviews/room/${roomId}`).then(setSession).catch(() => {
      setError("Failed to load interview session.");
    });
  }, [roomId]);

  // Start recording once room scan is done and a webcam stream is available
  useEffect(() => {
    if (!roomScanDone || !session?.id || recordingStartedRef.current || !apiToken) return;
    const stream = isAiVoice ? proctoring.webcamStream : localStream;
    if (!stream) return;
    recordingStartedRef.current = true;
    recording.startRecording(stream);
  }, [roomScanDone, session?.id, apiToken, isAiVoice, proctoring.webcamStream, localStream, recording]);

  const handleRoomScanComplete = useCallback((_result: ScanResult) => {
    setRoomScanDone(true);
  }, []);

  const handleVoiceFinish = useCallback((report: InterviewReport) => {
    recording.stopRecording();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setVoiceReport(report);
  }, [recording]);

  const createPeerConnection = useCallback((targetId: string, isInitiator: boolean) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    peersRef.current.set(targetId, pc);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && socketRef.current) {
        socketRef.current.emit("ice-candidate", { roomId, targetId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      if (!e.streams[0]) return;
      setParticipants((prev) => {
        const next = new Map(prev);
        const existing = next.get(targetId) ?? {
          socketId: targetId,
          displayName: "Interviewer",
          role: "interviewer",
        };
        next.set(targetId, { ...existing, stream: e.streams[0] });
        return next;
      });
    };

    if (isInitiator) {
      pc.createOffer().then((offer) => {
        pc.setLocalDescription(offer);
        socketRef.current?.emit("offer", { roomId, targetId, sdp: offer });
      });
    }

    return pc;
  }, [roomId]);

  const joinRoom = useCallback(async () => {
    if (!candidate || !roomId) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      setLocalStream(stream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const socketToken = localStorage.getItem("candidate_token") || "";
      const socket = io(SOCKET_URL, {
        transports: ["websocket"],
        auth: { token: socketToken },
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        setConnected(true);
        socket.emit("join-room", {
          roomId,
          userId: candidate.id,
          displayName: `${candidate.firstName} ${candidate.lastName}`,
          role: "candidate",
        });
      });

      socket.on("connect_error", () => {
        setError("Failed to authenticate interview connection.");
      });

      socket.on("auth-error", (data: { error?: string }) => {
        setError(data.error || "Failed to authenticate interview connection.");
      });

      socket.on("room-state", (state: { participants: Participant[]; recording: boolean }) => {
        const map = new Map<string, Participant>();
        state.participants.forEach((p) => {
          if (p.socketId !== socket.id) {
            map.set(p.socketId, p);
            createPeerConnection(p.socketId, true);
          }
        });
        setParticipants(map);
      });

      socket.on("user-joined", (p: Participant) => {
        setParticipants((prev) => {
          const next = new Map(prev);
          next.set(p.socketId, p);
          return next;
        });
        createPeerConnection(p.socketId, true);
      });

      socket.on("user-left", (data: { socketId: string }) => {
        setParticipants((prev) => {
          const next = new Map(prev);
          next.delete(data.socketId);
          return next;
        });
        const pc = peersRef.current.get(data.socketId);
        if (pc) { pc.close(); peersRef.current.delete(data.socketId); }
      });

      socket.on("offer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string }) => {
        const pc = createPeerConnection(data.senderId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", { roomId, targetId: data.senderId, sdp: answer });
      });

      socket.on("answer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string }) => {
        const pc = peersRef.current.get(data.senderId);
        if (pc && pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        }
      });

      socket.on("ice-candidate", async (data: { candidate: RTCIceCandidateInit; senderId: string }) => {
        const pc = peersRef.current.get(data.senderId);
        if (pc) await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      });

      socket.on("media-state", (data: { socketId: string; audio: boolean; video: boolean }) => {
        setParticipants((prev) => {
          const next = new Map(prev);
          const existing = next.get(data.socketId);
          if (existing) {
            next.set(data.socketId, { ...existing, audio: data.audio, video: data.video });
          }
          return next;
        });
      });

      socket.on("observer-joined", (data: { socketId: string }) => {
        createPeerConnection(data.socketId, true);
      });

      socket.on("disconnect", () => setConnected(false));

    } catch (err) {
      setError("Camera/Microphone access denied.");
    }
  }, [candidate, roomId, createPeerConnection]);

  // Attach local stream to video element whenever stream or layout mode changes.
  useEffect(() => {
    const stream = isAiVoice ? proctoring.webcamStream : localStream;
    if (localVideoRef.current && stream) {
      localVideoRef.current.srcObject = stream;
    }
  }, [localStream, isAiVoice, proctoring.webcamStream]);

  useEffect(() => {
    if (session && candidate) joinRoom();
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      peersRef.current.forEach((pc) => pc.close());
      socketRef.current?.disconnect();
    };
  }, [session, candidate, joinRoom]);

  const toggleAudio = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = !audioEnabled; });
      setAudioEnabled(!audioEnabled);
      socketRef.current?.emit("media-state", { roomId, audio: !audioEnabled, video: videoEnabled });
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = !videoEnabled; });
      setVideoEnabled(!videoEnabled);
      socketRef.current?.emit("media-state", { roomId, audio: audioEnabled, video: !videoEnabled });
    }
  };

  if (error) return (
    <div className="flex h-screen items-center justify-center bg-white">
      <div className="text-center">
        <p className="text-red-600 font-medium">{error}</p>
        <button type="button" onClick={() => window.location.href = "/interviews"} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-500">
          Back to Interviews
        </button>
      </div>
    </div>
  );

  const remoteParticipants = Array.from(participants.entries());
  const totalTiles = remoteParticipants.length + 1;
  const gridCols = totalTiles === 2 ? "grid-cols-2" : totalTiles <= 4 ? "grid-cols-2" : "grid-cols-3";

  // Stream used for room scan (camera acquired by proctoring hook for AI, joinRoom for standard)
  const webcamStreamForScan = isAiVoice ? proctoring.webcamStream : localStream;
  const showRoomScan = !!session && !roomScanDone && !!webcamStreamForScan;

  return (
    <div className="flex h-screen flex-col bg-white">
      {/* ── Room scan pre-interview gate ── */}
      {showRoomScan && (
        <RoomScanModal
          sessionId={session.id}
          apiToken={apiToken}
          apiBase={API_BASE}
          webcamStream={webcamStreamForScan}
          required={false}
          onComplete={handleRoomScanComplete}
          onSkip={() => setRoomScanDone(true)}
        />
      )}

      {/* ── Header ── */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-5 py-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white text-xs font-bold">IV</div>
          <div>
            <h1 className="text-sm font-semibold text-gray-900 leading-tight">{session?.title || "Interview Room"}</h1>
            <p className="text-xs text-gray-500">{session?.companyName}{session?.jobTitle ? ` · ${session.jobTitle}` : ""}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${connected ? "bg-green-500" : "bg-gray-400"}`} />
            <span className="text-xs text-gray-500">{connected ? "Connected" : "Connecting…"}</span>
          </div>
          {recording.state.isRecording && (
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-xs text-gray-500">Recording</span>
            </div>
          )}
        </div>
      </div>

      {/* ── Main content ── */}
      <div className="flex flex-1 overflow-hidden bg-gray-50">
        {/* ── AI Voice Interview mode ── */}
        {isAiVoice ? (
          <div className="flex-1 p-6 relative">
            {/* Floating Local Video Preview */}
            {!voiceReport && (
              <div className="absolute top-10 right-10 z-20 w-48 overflow-hidden rounded-xl border-2 border-indigo-500 bg-gray-900 shadow-2xl transition-all hover:scale-105 sm:w-64">
                <div className="relative aspect-video">
                  <video ref={attachLocalVideo} autoPlay muted playsInline className="h-full w-full object-cover mirror-mode" />
                  <div className="absolute bottom-2 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                    You
                  </div>
                  {!videoEnabled && (
                    <div className="absolute inset-0 flex items-center justify-center bg-gray-800">
                      <div className="h-10 w-10 items-center justify-center rounded-full bg-gray-700 text-lg text-white flex">
                        {candidate?.firstName?.[0] ?? "?"}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {voiceReport ? (
              <div className="flex h-full flex-col items-center justify-center gap-6">
                <div className="text-center">
                  <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
                    <span className="text-2xl">✓</span>
                  </div>
                  <h2 className="text-2xl font-bold text-gray-900">Interview Complete</h2>
                  <p className="mt-1 text-sm text-gray-500">Your responses have been recorded and will be evaluated.</p>
                </div>
                <div className="grid grid-cols-3 gap-4 text-center">
                  {(["technical", "communication", "confidence"] as const).map((k) => (
                    <div key={k} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                      <div className="text-3xl font-black text-indigo-600">{voiceReport[k]}</div>
                      <div className="mt-1 text-xs font-medium capitalize text-gray-500">{k}</div>
                    </div>
                  ))}
                </div>
                <div className="max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-sm text-sm text-gray-700 space-y-2">
                  <p className="font-semibold text-gray-900">Recommendation: <span className="text-indigo-600">{voiceReport.recommendation}</span></p>
                  <p><span className="font-medium text-emerald-600">Strengths:</span> {voiceReport.strengths}</p>
                  <p><span className="font-medium text-amber-600">Improve:</span> {voiceReport.weaknesses}</p>
                </div>
                <button
                  type="button"
                  onClick={() => { window.location.href = "/interviews"; }}
                  className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
                >
                  Back to Interviews
                </button>
              </div>
            ) : (
              <VoiceInterviewPanel
                token={token || ""}
                candidateId={session?.candidate_id || candidate?.id || ""}
                jobId={session?.job_id || ""}
                interviewId={session?.interview_id || ""}
                vapiKey={session?.vapiPublicKey || ""}
                profile={{
                  name: `${candidate?.firstName ?? ""} ${candidate?.lastName ?? ""}`.trim(),
                  email: candidate?.email ?? "",
                  role: session?.jobTitle ?? "Software Engineer",
                  skills: "",
                  experience: "",
                }}
                proctoring={proctoring}
                onFinish={handleVoiceFinish}
              />
            )}
          </div>
        ) : (
          /* ── Standard WebRTC interview mode ── */
          <div className="flex flex-1 flex-col p-4 gap-4">
            {remoteParticipants.length === 0 ? (
              /* No interviewer yet — keep self-view small, don't fill the screen */
              <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-2xl bg-gray-900 shadow-md">
                <div className="flex flex-col items-center gap-3 text-gray-300">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-700 text-2xl">
                    🕓
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:0ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:300ms]" />
                    <span className="text-xs text-gray-400 ml-1">Waiting for interviewer to join…</span>
                  </div>
                </div>

                {/* Compact local video preview */}
                <div className="absolute bottom-4 right-4 w-40 overflow-hidden rounded-xl border-2 border-indigo-500 bg-gray-900 shadow-2xl sm:w-56">
                  <div className="relative aspect-video">
                    <video ref={attachLocalVideo} autoPlay muted playsInline className="h-full w-full object-cover mirror-mode" />
                    <div className="absolute bottom-2 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                      You
                    </div>
                    {!videoEnabled && (
                      <div className="absolute inset-0 flex items-center justify-center bg-gray-800">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-700 text-lg text-white">
                          {candidate?.firstName?.[0] ?? "?"}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className={`grid flex-1 gap-3 ${gridCols}`}>
                {/* Local video */}
                <div className="relative overflow-hidden rounded-2xl bg-gray-900 shadow-md">
                  <video ref={attachLocalVideo} autoPlay muted playsInline className="h-full w-full object-cover mirror-mode" />
                  <div className="absolute bottom-3 left-3 rounded-md bg-black/50 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
                    You
                  </div>
                  {!videoEnabled && (
                    <div className="absolute inset-0 flex items-center justify-center bg-gray-800">
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-700 text-2xl text-white">
                        {candidate?.firstName?.[0] ?? "?"}
                      </div>
                    </div>
                  )}
                </div>
                {/* Remote participants */}
                {remoteParticipants.map(([sid, p]) => (
                  <div key={sid} className="relative overflow-hidden rounded-2xl bg-gray-900 shadow-md">
                    {p.stream
                      ? <RemoteVideo stream={p.stream} />
                      : (
                        <div className="flex h-full items-center justify-center bg-gray-800">
                          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-2xl font-bold text-white">
                            {p.displayName?.[0] ?? "?"}
                          </div>
                        </div>
                      )
                    }
                    <div className="absolute bottom-3 left-3 rounded-md bg-black/50 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
                      {p.displayName}
                    </div>
                    {p.audio === false && (
                      <div className="absolute top-3 right-3 rounded-full bg-red-600/80 px-1.5 py-0.5 text-xs text-white">🔇</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Controls — WebRTC only ── */}
      {!isAiVoice && (
        <div className="flex items-center justify-center gap-3 border-t border-gray-200 bg-white px-4 py-3 shadow-sm">
          <button
            type="button"
            onClick={toggleAudio}
            title={audioEnabled ? "Mute" : "Unmute"}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-lg transition-colors ${
              audioEnabled ? "bg-gray-100 text-gray-700 hover:bg-gray-200" : "bg-red-100 text-red-600 hover:bg-red-200"
            }`}
          >
            {audioEnabled ? "🎤" : "🔇"}
          </button>
          <button
            type="button"
            onClick={toggleVideo}
            title={videoEnabled ? "Stop video" : "Start video"}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-lg transition-colors ${
              videoEnabled ? "bg-gray-100 text-gray-700 hover:bg-gray-200" : "bg-red-100 text-red-600 hover:bg-red-200"
            }`}
          >
            {videoEnabled ? "📹" : "📷"}
          </button>
          <button
            type="button"
            onClick={() => {
              recording.stopRecording();
              window.location.href = "/interviews";
            }}
            className="rounded-full bg-red-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
          >
            Leave
          </button>
        </div>
      )}
    </div>
  );
}

function RemoteVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline className="h-full w-full object-cover" />;
}

export default function InterviewRoomPage() {
  return <Suspense fallback={<div>Loading…</div>}><InterviewRoomInner /></Suspense>;
}
