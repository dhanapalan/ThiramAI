"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";

const SOCKET_URL =
  process.env.NEXT_PUBLIC_INTERVIEW_WS_URL || "http://localhost:5001";
const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export interface ActiveSession {
  id: string;
  interview_id: string;
  room_id: string;
  status: string;
  start_time: string;
  title: string;
  scheduled_at: string;
  duration: number;
  interview_type: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  participants: { id: string; userId: string; role: string; displayName: string; joinedAt: string }[] | null;
  panel: { interviewerId: string; name: string; role: string; isLead: boolean }[] | null;
  liveParticipantCount: number;
}

interface RemoteStream {
  senderId: string;
  displayName: string;
  stream: MediaStream;
}

interface Props {
  session: ActiveSession;
  userId: string;
  displayName: string;
  onDoubleClick: () => void;
  isSelected: boolean;
}

export function InterviewTile({ session, userId, displayName, onDoubleClick, isSelected }: Props) {
  const [remoteStreams, setRemoteStreams] = useState<RemoteStream[]>([]);
  const [connected, setConnected] = useState(false);
  const [chatMessages, setChatMessages] = useState<{ displayName: string; message: string }[]>([]);
  const [recording, setRecording] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const mountedRef = useRef(true);

  const elapsed = session.start_time
    ? Math.floor((Date.now() - new Date(session.start_time).getTime()) / 1000)
    : 0;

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
            return prev.map((s) => s.senderId === senderId ? { ...s, stream: e.streams[0] } : s);
          }
          return [...prev, { senderId, displayName: senderName, stream: e.streams[0] }];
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
      // Participants will send offers to us via observer-joined; we just note who's there
    });

    // Receive offers from participants (they create offers to observers)
    socket.on("offer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string; displayName: string }) => {
      if (!mountedRef.current) return;
      const pc = createObserverPeer(data.senderId, data.displayName);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", {
          roomId: session.room_id,
          targetId: data.senderId,
          sdp: answer,
        });
      } catch (err) {
        console.error("Observer offer handling error:", err);
      }
    });

    socket.on("answer", async (data: { sdp: RTCSessionDescriptionInit; senderId: string }) => {
      const pc = peersRef.current.get(data.senderId);
      if (pc) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        } catch (err) {
          console.error("Observer answer handling error:", err);
        }
      }
    });

    socket.on("ice-candidate", async (data: { candidate: RTCIceCandidateInit; senderId: string }) => {
      const pc = peersRef.current.get(data.senderId);
      if (pc) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch (err) {
          console.error("Observer ICE error:", err);
        }
      }
    });

    socket.on("user-left", (data: { socketId: string }) => {
      if (!mountedRef.current) return;
      const pc = peersRef.current.get(data.socketId);
      if (pc) { pc.close(); peersRef.current.delete(data.socketId); }
      setRemoteStreams((prev) => prev.filter((s) => s.senderId !== data.socketId));
    });

    socket.on("chat-message", (msg: { displayName: string; message: string }) => {
      if (!mountedRef.current) return;
      setChatMessages((prev) => [...prev.slice(-49), { displayName: msg.displayName, message: msg.message }]);
    });

    socket.on("recording-status", (data: { recording: boolean }) => {
      if (!mountedRef.current) return;
      setRecording(data.recording);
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

  const typeIcon: Record<string, string> = {
    video: "🎥", phone: "📞", in_person: "🏢", technical: "💻", behavioral: "🗣️",
  };

  return (
    <div
      onDoubleClick={onDoubleClick}
      className={`group relative cursor-pointer overflow-hidden rounded-2xl border-2 bg-gray-900 transition-all hover:border-blue-400 hover:shadow-lg hover:shadow-blue-500/10 ${
        isSelected ? "border-blue-500 ring-2 ring-blue-500/30" : "border-gray-700"
      }`}
    >
      {/* Video area */}
      <div className="relative aspect-video bg-gray-800">
        {remoteStreams.length > 0 ? (
          <div className={`grid h-full w-full ${
            remoteStreams.length === 1 ? "grid-cols-1" :
            remoteStreams.length <= 4 ? "grid-cols-2" : "grid-cols-3"
          }`}>
            {remoteStreams.map((rs) => (
              <TileVideo key={rs.senderId} stream={rs.stream} name={rs.displayName} />
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <div className="text-center">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-gray-700">
                <span className="text-xl">📹</span>
              </div>
              <p className="text-xs text-gray-500">
                {connected ? "Waiting for video…" : "Connecting…"}
              </p>
            </div>
          </div>
        )}

        {/* Overlays */}
        <div className="absolute left-2 top-2 flex items-center gap-2">
          <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
            connected ? "bg-green-500/80 text-white" : "bg-gray-600/80 text-gray-300"
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-white animate-pulse" : "bg-gray-400"}`} />
            {connected ? "LIVE" : "..."}
          </span>
          {recording && (
            <span className="flex items-center gap-1 rounded-full bg-red-600/80 px-2 py-0.5 text-[10px] font-medium text-white">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              REC
            </span>
          )}
        </div>

        <div className="absolute right-2 top-2">
          <span className="rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-gray-300">
            👥 {session.liveParticipantCount}
          </span>
        </div>

        {/* Duration */}
        <div className="absolute bottom-2 right-2">
          <ElapsedTimer startSeconds={elapsed} />
        </div>

        {/* Double-click hint */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-opacity group-hover:bg-black/20 group-hover:opacity-100">
          <span className="rounded-lg bg-black/70 px-3 py-1.5 text-xs font-medium text-white">
            Double-click to expand
          </span>
        </div>
      </div>

      {/* Info bar */}
      <div className="border-t border-gray-700/50 p-3">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="truncate text-sm font-semibold text-white">
            {typeIcon[session.interview_type] || "📋"} {session.title}
          </h3>
          <span className="ml-2 shrink-0 rounded-full bg-yellow-500/20 px-2 py-0.5 text-[10px] font-medium text-yellow-400">
            In Progress
          </span>
        </div>
        <p className="truncate text-xs text-gray-400">
          {session.candidateName} · {session.jobTitle}
        </p>
        {session.panel && session.panel.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {session.panel.slice(0, 3).map((p) => (
              <span key={p.interviewerId} className="rounded bg-gray-800 px-1.5 py-0.5 text-[10px] text-gray-400">
                {p.name} {p.isLead && "⭐"}
              </span>
            ))}
            {session.panel.length > 3 && (
              <span className="rounded bg-gray-800 px-1.5 py-0.5 text-[10px] text-gray-500">
                +{session.panel.length - 3}
              </span>
            )}
          </div>
        )}
        {chatMessages.length > 0 && (
          <div className="mt-2 rounded bg-gray-800/50 p-1.5">
            <p className="truncate text-[10px] text-gray-500">
              💬 <span className="text-gray-400">{chatMessages[chatMessages.length - 1].displayName}:</span>{" "}
              {chatMessages[chatMessages.length - 1].message}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Mini video element for tile ─── */
function TileVideo({ stream, name }: { stream: MediaStream; name: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <video ref={ref} autoPlay playsInline muted className="h-full w-full object-cover" />
      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 py-0.5 text-[9px] text-white">
        {name}
      </span>
    </div>
  );
}

/* ─── Elapsed time timer ─── */
function ElapsedTimer({ startSeconds }: { startSeconds: number }) {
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
    <span className="rounded-full bg-black/60 px-2 py-0.5 font-mono text-[10px] text-gray-300">
      ⏱ {fmt}
    </span>
  );
}
