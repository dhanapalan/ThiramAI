"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import type { ActiveSession } from "./interview-tile";

const SOCKET_URL =
  process.env.NEXT_PUBLIC_INTERVIEW_WS_URL || "http://localhost:5001";
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

interface RemoteStream {
  senderId: string;
  displayName: string;
  stream: MediaStream;
  audio: boolean;
  video: boolean;
}

interface ChatMsg {
  senderId: string;
  displayName: string;
  message: string;
  timestamp: string;
}

interface Props {
  session: ActiveSession;
  userId: string;
  displayName: string;
  onClose: () => void;
}

export function InterviewFullView({ session, userId, displayName, onClose }: Props) {
  const [remoteStreams, setRemoteStreams] = useState<RemoteStream[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [connected, setConnected] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [showInfo, setShowInfo] = useState(true);

  const socketRef = useRef<Socket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const mountedRef = useRef(true);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const elapsed = session.start_time
    ? Math.floor((Date.now() - new Date(session.start_time).getTime()) / 1000)
    : 0;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  const createObserverPeer = useCallback(
    (senderId: string, senderName: string) => {
      if (peersRef.current.has(senderId)) return peersRef.current.get(senderId)!;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current.set(senderId, pc);

      pc.onicecandidate = (e) => {
        if (e.candidate && socketRef.current) {
          socketRef.current.emit("ice-candidate", {
            roomId: session.room_id,
            targetId: senderId,
            candidate: e.candidate,
          });
        }
      };

      pc.ontrack = (e) => {
        if (!mountedRef.current) return;
        setRemoteStreams((prev) => {
          const exists = prev.find((s) => s.senderId === senderId);
          if (exists) {
            return prev.map((s) =>
              s.senderId === senderId ? { ...s, stream: e.streams[0] } : s
            );
          }
          return [...prev, { senderId, displayName: senderName, stream: e.streams[0], audio: true, video: true }];
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          pc.close();
          peersRef.current.delete(senderId);
          if (mountedRef.current) {
            setRemoteStreams((prev) => prev.filter((s) => s.senderId !== senderId));
          }
        }
      };

      return pc;
    },
    [session.room_id]
  );

  useEffect(() => {
    mountedRef.current = true;
    const socketToken = localStorage.getItem("accessToken") || "";
    const socket = io(SOCKET_URL, {
      transports: ["websocket"],
      auth: { token: socketToken },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      if (!mountedRef.current) return;
      setConnected(true);
      socket.emit("observe-room", {
        roomId: session.room_id,
        userId,
        displayName: `Observer: ${displayName}`,
      });
    });

    socket.on("room-state", (state: { participants: { socketId: string; displayName: string }[]; recording: boolean }) => {
      if (!mountedRef.current) return;
      setRecording(state.recording);
    });

    socket.on("offer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string; displayName: string }) => {
      if (!mountedRef.current) return;
      const pc = createObserverPeer(data.senderId, data.displayName);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", { roomId: session.room_id, targetId: data.senderId, sdp: answer });
      } catch (err) {
        console.error("Full view offer error:", err);
      }
    });

    socket.on("answer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string }) => {
      const pc = peersRef.current.get(data.senderId);
      if (pc) {
        try { await pc.setRemoteDescription(new RTCSessionDescription(data.sdp)); } catch {}
      }
    });

    socket.on("ice-candidate", async (data: { candidate: RTCIceCandidateInit; senderId: string }) => {
      const pc = peersRef.current.get(data.senderId);
      if (pc) {
        try { await pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
      }
    });

    socket.on("user-joined", (data: { socketId: string; displayName: string }) => {
      // New participant joined; they will send us an offer
    });

    socket.on("user-left", (data: { socketId: string }) => {
      if (!mountedRef.current) return;
      const pc = peersRef.current.get(data.socketId);
      if (pc) { pc.close(); peersRef.current.delete(data.socketId); }
      setRemoteStreams((prev) => prev.filter((s) => s.senderId !== data.socketId));
    });

    socket.on("media-state", (data: { socketId: string; audio: boolean; video: boolean }) => {
      if (!mountedRef.current) return;
      setRemoteStreams((prev) =>
        prev.map((s) =>
          s.senderId === data.socketId ? { ...s, audio: data.audio, video: data.video } : s
        )
      );
    });

    socket.on("chat-message", (msg: ChatMsg) => {
      if (!mountedRef.current) return;
      setChatMessages((prev) => [...prev, msg]);
    });

    socket.on("recording-status", (data: { recording: boolean }) => {
      if (!mountedRef.current) return;
      setRecording(data.recording);
    });

    socket.on("screen-share-started", (data: { displayName: string }) => {
      if (!mountedRef.current) return;
      setChatMessages((prev) => [
        ...prev,
        { senderId: "system", displayName: "System", message: `${data.displayName} started screen sharing`, timestamp: new Date().toISOString() },
      ]);
    });

    socket.on("disconnect", () => {
      if (mountedRef.current) setConnected(false);
    });

    return () => {
      mountedRef.current = false;
      peersRef.current.forEach((pc) => pc.close());
      peersRef.current.clear();
      socket.disconnect();
    };
  }, [session.room_id, userId, displayName, createObserverPeer]);

  const typeLabel: Record<string, string> = {
    video: "Video Call", phone: "Phone", in_person: "In-Person", technical: "Technical", behavioral: "Behavioral",
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-700 px-5 py-3">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="rounded-lg bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-300 hover:bg-gray-700 hover:text-white"
          >
            ← Back to Dashboard
          </button>
          <div>
            <h1 className="text-base font-semibold text-white">{session.title}</h1>
            <p className="text-xs text-gray-400">
              {session.candidateName} · {session.jobTitle} · {typeLabel[session.interview_type] || session.interview_type}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {recording && (
            <span className="flex items-center gap-1.5 text-xs text-red-400">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              Recording
            </span>
          )}
          <ElapsedFull startSeconds={elapsed} />
          <span className={`h-2.5 w-2.5 rounded-full ${connected ? "bg-green-400" : "bg-red-400"}`} />
          <span className="text-xs text-gray-400">{remoteStreams.length} connected</span>
          <button
            onClick={() => setShowInfo(!showInfo)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${showInfo ? "bg-blue-600 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}
          >
            ℹ️ Details
          </button>
          <button
            onClick={() => setShowChat(!showChat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${showChat ? "bg-blue-600 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}
          >
            💬 Chat
          </button>
        </div>
      </div>

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Video grid */}
        <div className="flex-1 p-4">
          {remoteStreams.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <div className="text-center">
                <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-gray-800">
                  <span className="text-3xl">📹</span>
                </div>
                <p className="text-sm text-gray-500">
                  {connected ? "Waiting for participants to share video…" : "Connecting to interview room…"}
                </p>
              </div>
            </div>
          ) : (
            <div className={`grid h-full gap-3 ${
              remoteStreams.length === 1 ? "grid-cols-1" :
              remoteStreams.length === 2 ? "grid-cols-2" :
              remoteStreams.length <= 4 ? "grid-cols-2 grid-rows-2" :
              remoteStreams.length <= 6 ? "grid-cols-3 grid-rows-2" :
              "grid-cols-3 grid-rows-3"
            }`}>
              {remoteStreams.map((rs) => (
                <FullViewVideo
                  key={rs.senderId}
                  stream={rs.stream}
                  name={rs.displayName}
                  audio={rs.audio}
                  video={rs.video}
                />
              ))}
            </div>
          )}
        </div>

        {/* Side panels */}
        <div className={`flex transition-all ${showChat || showInfo ? "w-96" : "w-0"}`}>
          <div className="flex w-full flex-col border-l border-gray-700 bg-gray-800">
            {/* Info panel */}
            {showInfo && (
              <div className="shrink-0 border-b border-gray-700 p-4">
                <h3 className="mb-3 text-sm font-semibold text-white">Interview Details</h3>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Candidate</dt>
                    <dd className="text-gray-200">{session.candidateName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Email</dt>
                    <dd className="text-gray-200">{session.candidateEmail}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Position</dt>
                    <dd className="text-gray-200">{session.jobTitle}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Type</dt>
                    <dd className="text-gray-200">{typeLabel[session.interview_type] || session.interview_type}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Duration</dt>
                    <dd className="text-gray-200">{session.duration} min</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Scheduled</dt>
                    <dd className="text-gray-200">{new Date(session.scheduled_at).toLocaleString()}</dd>
                  </div>
                </dl>

                {/* Panel members */}
                {session.panel && session.panel.length > 0 && (
                  <div className="mt-3">
                    <h4 className="mb-1.5 text-xs font-medium text-gray-400">Panel Members</h4>
                    <div className="space-y-1">
                      {session.panel.map((p) => (
                        <div key={p.interviewerId} className="flex items-center justify-between rounded bg-gray-700/50 px-2 py-1">
                          <span className="text-xs text-gray-300">{p.name}</span>
                          <span className="text-[10px] text-gray-500">
                            {p.role} {p.isLead && "⭐ Lead"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live participants */}
                {session.participants && session.participants.length > 0 && (
                  <div className="mt-3">
                    <h4 className="mb-1.5 text-xs font-medium text-gray-400">Active Participants</h4>
                    <div className="space-y-1">
                      {session.participants.map((p) => (
                        <div key={p.id} className="flex items-center justify-between rounded bg-gray-700/50 px-2 py-1">
                          <span className="text-xs text-gray-300">{p.displayName}</span>
                          <span className="text-[10px] text-gray-500">{p.role}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Chat panel */}
            {showChat && (
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="border-b border-gray-700 px-4 py-2">
                  <h3 className="text-sm font-semibold text-white">Live Chat (Read-only)</h3>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {chatMessages.length === 0 ? (
                    <p className="text-center text-xs text-gray-600">No messages yet</p>
                  ) : (
                    chatMessages.map((msg, i) => (
                      <div key={i} className={msg.senderId === "system" ? "text-center" : ""}>
                        {msg.senderId === "system" ? (
                          <p className="text-[10px] italic text-gray-600">{msg.message}</p>
                        ) : (
                          <>
                            <span className="text-[10px] font-medium text-blue-400">{msg.displayName}</span>
                            <p className="text-xs text-gray-300">{msg.message}</p>
                          </>
                        )}
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Fullscreen video element ─── */
function FullViewVideo({ stream, name, audio, video: videoEnabled }: { stream: MediaStream; name: string; audio: boolean; video: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="relative overflow-hidden rounded-xl bg-gray-800">
      {videoEnabled !== false ? (
        <video ref={ref} autoPlay playsInline muted className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gray-700 text-3xl text-white">
            {name?.[0]?.toUpperCase() || "?"}
          </div>
        </div>
      )}
      <div className="absolute bottom-3 left-3 flex items-center gap-2">
        <span className="rounded-lg bg-black/70 px-2.5 py-1 text-xs font-medium text-white">
          {name}
        </span>
        {audio === false && (
          <span className="rounded-lg bg-red-600/80 px-2 py-1 text-xs text-white">🔇</span>
        )}
        {videoEnabled === false && (
          <span className="rounded-lg bg-red-600/80 px-2 py-1 text-xs text-white">📷</span>
        )}
      </div>
    </div>
  );
}

/* ─── Elapsed timer (full view) ─── */
function ElapsedFull({ startSeconds }: { startSeconds: number }) {
  const [secs, setSecs] = useState(startSeconds);

  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const fmt = h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;

  return (
    <span className="rounded-lg bg-gray-800 px-3 py-1 font-mono text-sm text-gray-300">
      ⏱ {fmt}
    </span>
  );
}
