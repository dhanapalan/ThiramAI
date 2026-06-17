"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { io, Socket } from "socket.io-client";
import { LiveAnalysisDashboard } from "@/components/live-analysis-dashboard";

interface Participant {
  socketId: string;
  userId?: string;
  displayName: string;
  role: string;
  stream?: MediaStream;
  audio?: boolean;
  video?: boolean;
}

interface ChatMsg {
  senderId: string;
  displayName: string;
  message: string;
  timestamp: string;
}

interface SessionInfo {
  id: string;
  interview_id: string;
  room_id: string;
  status: string;
  candidateName: string;
  jobTitle: string;
  title: string;
  scheduled_at: string;
  duration: number;
}

const SOCKET_URL = process.env.NEXT_PUBLIC_INTERVIEW_WS_URL || "http://localhost:5001";
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function VideoRoomPage() {
  const { roomId } = useParams();
  const { user } = useAuth();

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant>>(new Map());
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [connected, setConnected] = useState(false);
  const [proctoringFlags, setProctoringFlags] = useState<any[]>([]);
  const [error, setError] = useState("");

  const socketRef = useRef<Socket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Load session info
  useEffect(() => {
    api.get<SessionInfo>(`/sessions/room/${roomId}`).then(setSession).catch(() => {
      setError("Failed to load session. The room may not exist.");
    });
  }, [roomId]);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  const createPeerConnection = useCallback((targetId: string, isInitiator: boolean) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    peersRef.current.set(targetId, pc);

    // Add local tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current!));
    }

    // Handle ICE candidates
    pc.onicecandidate = (e) => {
      if (e.candidate && socketRef.current) {
        socketRef.current.emit("ice-candidate", {
          roomId, targetId, candidate: e.candidate,
        });
      }
    };

    // Handle remote stream — always upsert so tracks arriving before
    // user-joined state update don't get silently dropped.
    pc.ontrack = (e) => {
      if (!e.streams[0]) return;
      setParticipants((prev) => {
        const next = new Map(prev);
        const existing = next.get(targetId) ?? {
          socketId: targetId,
          displayName: "Participant",
          role: "interviewer",
        };
        next.set(targetId, { ...existing, stream: e.streams[0] });
        return next;
      });
    };

    // Create and send offer if initiator
    if (isInitiator) {
      pc.createOffer().then((offer) => {
        pc.setLocalDescription(offer);
        socketRef.current?.emit("offer", { roomId, targetId, sdp: offer });
      });
    }

    return pc;
  }, [roomId]);

  // Connect to room
  const joinRoom = useCallback(async () => {
    if (!user || !roomId) return;

    try {
      // Get media stream
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      // Connect socket
      const socketToken = localStorage.getItem("accessToken") || "";
      const socket = io(SOCKET_URL, {
        transports: ["websocket"],
        auth: { token: socketToken },
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        setConnected(true);
        socket.emit("join-room", {
          roomId,
          userId: user.id,
          displayName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email,
          role: user.roles[0] || "interviewer",
        });
      });

      socket.on("connect_error", () => {
        setError("Failed to authenticate room connection.");
      });

      socket.on("auth-error", (data: { error?: string }) => {
        setError(data.error || "Failed to authenticate room connection.");
      });

      // Room state (existing participants)
      socket.on("room-state", (state: { participants: Participant[]; recording: boolean }) => {
        setRecording(state.recording);
        const map = new Map<string, Participant>();
        state.participants.forEach((p) => {
          if (p.socketId !== socket.id) {
            map.set(p.socketId, p);
            createPeerConnection(p.socketId, true);
          }
        });
        setParticipants(map);
      });

      // New user joined
      socket.on("user-joined", (p: Participant) => {
        setParticipants((prev) => {
          const next = new Map(prev);
          next.set(p.socketId, p);
          return next;
        });
        createPeerConnection(p.socketId, true);
      });

      // User left
      socket.on("user-left", (data: { socketId: string }) => {
        setParticipants((prev) => {
          const next = new Map(prev);
          next.delete(data.socketId);
          return next;
        });
        const pc = peersRef.current.get(data.socketId);
        if (pc) { pc.close(); peersRef.current.delete(data.socketId); }
      });

      // WebRTC signaling
      socket.on("offer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string; displayName: string }) => {
        const pc = createPeerConnection(data.senderId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", { roomId, targetId: data.senderId, sdp: answer });
      });

      socket.on("answer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string }) => {
        const pc = peersRef.current.get(data.senderId);
        // Only set remote description when we actually sent an offer (have-local-offer).
        // Ignoring answers in stable state avoids the InvalidStateError from offer collisions.
        if (pc && pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        }
      });

      socket.on("ice-candidate", async (data: { candidate: RTCIceCandidateInit; senderId: string }) => {
        const pc = peersRef.current.get(data.senderId);
        if (pc) await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      });

      // Chat
      socket.on("chat-message", (msg: ChatMsg) => {
        setChatMessages((prev) => [...prev, msg]);
      });

      // Recording status
      socket.on("recording-status", (data: { recording: boolean }) => {
        setRecording(data.recording);
      });

      // Proctoring flags
      socket.on("proctoring-flag", (flag: any) => {
        setProctoringFlags((prev) => [flag, ...prev].slice(0, 10));
        // Also add to chat as a system message for visibility
        setChatMessages((prev) => [...prev, {
          senderId: "system", displayName: "System",
          message: `PROCTORING ALERT: ${flag.eventType} detected (${flag.severity})`,
          timestamp: new Date().toISOString(),
        }]);
      });

      // Media state from others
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

      // Screen sharing
      socket.on("screen-share-started", (data: { socketId: string; displayName: string }) => {
        setChatMessages((prev) => [...prev, {
          senderId: "system", displayName: "System",
          message: `${data.displayName} started screen sharing`,
          timestamp: new Date().toISOString(),
        }]);
      });

      socket.on("screen-share-stopped", () => {
        // handled in stream track ended
      });

      // Observer support: when an observer joins, create a one-way peer connection to send our stream
      socket.on("observer-joined", (data: { socketId: string }) => {
        createPeerConnection(data.socketId, true);
      });

      socket.on("observer-left", (data: { socketId: string }) => {
        const pc = peersRef.current.get(data.socketId);
        if (pc) { pc.close(); peersRef.current.delete(data.socketId); }
      });

      socket.on("disconnect", () => setConnected(false));

      // Register as participant in DB
      api.post(`/sessions/${session?.id || ""}/join`, {
        role: user.roles[0] || "interviewer",
        displayName: `${user.firstName || ""} ${user.lastName || ""}`.trim(),
      }).catch(() => {});

    } catch (err) {
      setError("Failed to access camera/microphone. Please check permissions.");
    }
  }, [user, roomId, session, createPeerConnection]);

  useEffect(() => {
    if (session && user) joinRoom();

    return () => {
      // Cleanup
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      peersRef.current.forEach((pc) => pc.close());
      socketRef.current?.disconnect();
    };
  }, [session, user, joinRoom]);

  // Toggle audio
  const toggleAudio = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = !audioEnabled; });
      setAudioEnabled(!audioEnabled);
      socketRef.current?.emit("media-state", { roomId, audio: !audioEnabled, video: videoEnabled });
    }
  };

  // Toggle video
  const toggleVideo = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = !videoEnabled; });
      setVideoEnabled(!videoEnabled);
      socketRef.current?.emit("media-state", { roomId, audio: audioEnabled, video: !videoEnabled });
    }
  };

  // Screen share
  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      socketRef.current?.emit("screen-share-stopped", { roomId });

      // Replace back to camera
      if (localStreamRef.current) {
        const videoTrack = localStreamRef.current.getVideoTracks()[0];
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          if (sender && videoTrack) sender.replaceTrack(videoTrack);
        });
      }
    } else {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        screenStreamRef.current = screenStream;
        setScreenSharing(true);
        socketRef.current?.emit("screen-share-started", { roomId });

        const screenTrack = screenStream.getVideoTracks()[0];
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          if (sender) sender.replaceTrack(screenTrack);
        });

        screenTrack.onended = () => {
          setScreenSharing(false);
          socketRef.current?.emit("screen-share-stopped", { roomId });
          if (localStreamRef.current) {
            const videoTrack = localStreamRef.current.getVideoTracks()[0];
            peersRef.current.forEach((pc) => {
              const sender = pc.getSenders().find((s) => s.track?.kind === "video");
              if (sender && videoTrack) sender.replaceTrack(videoTrack);
            });
          }
        };
      } catch {
        // user cancelled
      }
    }
  };

  // Send chat
  const sendChat = () => {
    if (!chatInput.trim() || !socketRef.current) return;
    socketRef.current.emit("chat-message", { roomId, message: chatInput.trim() });
    setChatInput("");
  };

  // Leave room
  const leaveRoom = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    peersRef.current.forEach((pc) => pc.close());
    socketRef.current?.disconnect();

    if (session) {
      api.patch(`/sessions/${session.id}/leave`, {}).catch(() => {});
    }

    window.location.href = "/recruiter/interviews";
  };

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-900">
        <div className="rounded-xl bg-white p-8 text-center">
          <p className="text-lg font-semibold text-red-600">Error</p>
          <p className="mt-2 text-sm text-gray-600">{error}</p>
          <a href="/recruiter/interviews" className="mt-4 inline-block text-sm text-blue-600 hover:underline">
            Back to Interviews
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-700 px-4 py-2">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold text-white">{session?.title || "Interview Room"}</h1>
          {session && (
            <span className="text-xs text-gray-400">{session.candidateName} · {session.jobTitle}</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {recording && (
            <span className="flex items-center gap-1 text-xs text-red-400">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              Recording
            </span>
          )}
          <span className={`h-2 w-2 rounded-full ${connected ? "bg-green-400" : "bg-red-400"}`} />
          <span className="text-xs text-gray-400">
            {participants.size + 1} participant{participants.size !== 0 ? "s" : ""}
          </span>
        </div>
      </div>

      {/* Video grid + chat */}
      <div className="flex flex-1 overflow-hidden">
        {/* Video grid */}
        <div className="flex-1 p-4">
          <div className={`grid h-full gap-3 ${
            participants.size === 0 ? "grid-cols-1" :
            participants.size <= 1 ? "grid-cols-2" :
            participants.size <= 3 ? "grid-cols-2 grid-rows-2" :
            "grid-cols-3 grid-rows-2"
          }`}>
            {/* Local video */}
            <div className="relative overflow-hidden rounded-xl bg-gray-800">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover"
              />
              <div className="absolute bottom-2 left-2 flex items-center gap-2">
                <span className="rounded bg-black/60 px-2 py-0.5 text-xs text-white">
                  You {!audioEnabled && "🔇"} {!videoEnabled && "📷"}
                </span>
              </div>
            </div>

            {/* Remote videos */}
            {Array.from(participants.entries()).map(([sid, p]) => (
              <div key={sid} className="relative overflow-hidden rounded-xl bg-gray-800">
                {p.stream ? (
                  <RemoteVideo stream={p.stream} />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-700 text-2xl text-white">
                      {p.displayName?.[0]?.toUpperCase() || "?"}
                    </div>
                  </div>
                )}
                <div className="absolute bottom-2 left-2">
                  <span className="rounded bg-black/60 px-2 py-0.5 text-xs text-white">
                    {p.displayName} {p.audio === false && "🔇"} {p.video === false && "📷"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Chat panel */}
        {showChat && (
          <div className="flex w-80 flex-col border-l border-gray-700 bg-gray-800">
            <div className="border-b border-gray-700 px-4 py-3">
              <h2 className="text-sm font-semibold text-white">Chat</h2>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {chatMessages.map((msg, i) => (
                <div key={i} className={msg.senderId === "system" ? "text-center text-xs text-gray-500" : ""}>
                  {msg.senderId !== "system" && (
                    <>
                      <span className="text-xs font-medium text-blue-400">{msg.displayName}</span>
                      <p className="text-sm text-gray-200">{msg.message}</p>
                    </>
                  )}
                  {msg.senderId === "system" && (
                    <p className={`rounded px-2 py-1 ${msg.message.includes("PROCTORING ALERT") ? "bg-red-900/40 text-red-300 border border-red-700/50" : ""}`}>
                      {msg.message}
                    </p>
                  )}
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <div className="border-t border-gray-700 p-3">
              <div className="flex gap-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendChat()}
                  placeholder="Type a message..."
                  className="flex-1 rounded-lg bg-gray-700 px-3 py-2 text-sm text-white placeholder-gray-400 focus:outline-none"
                />
                <button type="button" onClick={sendChat} className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-700">
                  Send
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Analysis Dashboard panel */}
        {showAnalysis && session && (
          <LiveAnalysisDashboard
            sessionId={session.id}
            sessionType="interview"
            liveFlags={proctoringFlags}
          />
        )}
      </div>

      {/* Controls bar */}
      <div className="flex items-center justify-center gap-4 border-t border-gray-700 bg-gray-800 px-4 py-3">
        <button
          type="button"
          onClick={toggleAudio}
          className={`rounded-full p-3 ${audioEnabled ? "bg-gray-700 text-white hover:bg-gray-600" : "bg-red-600 text-white hover:bg-red-700"}`}
          title={audioEnabled ? "Mute" : "Unmute"}
        >
          {audioEnabled ? "🎤" : "🔇"}
        </button>
        <button
          type="button"
          onClick={toggleVideo}
          className={`rounded-full p-3 ${videoEnabled ? "bg-gray-700 text-white hover:bg-gray-600" : "bg-red-600 text-white hover:bg-red-700"}`}
          title={videoEnabled ? "Turn off camera" : "Turn on camera"}
        >
          {videoEnabled ? "📹" : "📷"}
        </button>
        <button
          type="button"
          onClick={toggleScreenShare}
          className={`rounded-full p-3 ${screenSharing ? "bg-green-600 text-white" : "bg-gray-700 text-white hover:bg-gray-600"}`}
          title="Screen share"
        >
          🖥️
        </button>
        <button
          type="button"
          onClick={() => setShowChat(!showChat)}
          className={`rounded-full p-3 ${showChat ? "bg-blue-600 text-white" : "bg-gray-700 text-white hover:bg-gray-600"}`}
          title="Chat"
        >
          💬
        </button>
        <button
          type="button"
          onClick={() => setShowAnalysis(!showAnalysis)}
          className={`rounded-full p-3 ${showAnalysis ? "bg-purple-600 text-white" : "bg-gray-700 text-white hover:bg-gray-600"}`}
          title="Live Analysis"
        >
          📊
        </button>
        <button
          type="button"
          onClick={leaveRoom}
          className="rounded-full bg-red-600 px-6 py-3 text-sm font-medium text-white hover:bg-red-700"
        >
          Leave
        </button>
      </div>
    </div>
  );
}

// Component for remote video
function RemoteVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <video ref={ref} autoPlay playsInline className="h-full w-full object-cover" />
  );
}
