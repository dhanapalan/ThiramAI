import { Server as SocketIOServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { logger } from "./logger";
import { db, redis } from "./index";
import type { JwtPayload } from "./middleware/auth";

interface RoomState {
  participants: Map<string, { userId?: string; displayName: string; role: string }>;
  observers: Map<string, { userId?: string; displayName: string }>;
  recording: boolean;
  startedAt?: Date;
}

const rooms = new Map<string, RoomState>();
const JWT_SECRET = process.env.JWT_SECRET || "change-me-in-production";
const STAFF_ROOM_PERMISSIONS = new Set([
  "conduct_interview",
  "conduct_external_interview",
  "view_interviews",
]);
const MONITOR_PERMISSIONS = new Set([
  "conduct_interview",
  "conduct_external_interview",
  "view_interviews",
  "view_proctoring",
  "manage_proctoring",
]);

type SocketAuthUser = JwtPayload & {
  roles?: string[];
  permissions?: string[];
};

function ensureRoom(roomId: string): RoomState {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, { participants: new Map(), observers: new Map(), recording: false });
  }
  return rooms.get(roomId)!;
}

function getSocketToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.trim();
  }

  const header = socket.handshake.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }

  return null;
}

function hasAnyPermission(user: SocketAuthUser | undefined, required: Set<string>): boolean {
  if (!user?.permissions) return false;
  return user.permissions.some((permission) => required.has(permission));
}

async function loadRoomAccess(roomId: string) {
  const { rows: [room] } = await db.query(
    `SELECT s.room_id, i.candidate_id
     FROM interview_sessions s
     JOIN interviews i ON i.id = s.interview_id
     WHERE s.room_id = $1`,
    [roomId]
  );

  return room as { room_id: string; candidate_id: string | null } | undefined;
}

export function registerSignaling(io: SocketIOServer) {
  io.use((socket, next) => {
    const token = getSocketToken(socket);
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }

    try {
      socket.data.authUser = jwt.verify(token, JWT_SECRET) as SocketAuthUser;
      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });
  // Redis subscriber — initialized here to avoid circular-import timing issues
  const redisSub = redis.duplicate();
  redisSub.subscribe(
    "proctoring.flags",
    "ai.session.update",
    "session:started",
    "session:ended",
    "coding-session:started",
    "coding-session:finished"
  ).catch((err) => logger.error("Redis sub error:", err));

  // Listen for proctoring events and broadcast to recruiters/observers
  redisSub.on("message", (channel, message) => {
    try {
      const data = JSON.parse(message);

      if (channel === "proctoring.flags") {
        // 1. Always broadcast proctoring flags to the global monitor
        io.to("proctoring-monitor").emit("proctoring-flag", data);

        // 2. Also broadcast to specific interview room if applicable
        if (data.sessionType === "interview" && (data.roomId || data.sessionId)) {
          const targetRoom = data.roomId || data.sessionId;
          io.to(targetRoom).emit("proctoring-flag", data);
        }
      } else if (channel === "session:started") {
        // Interview session started
        io.to("proctoring-monitor").emit("interview-session-started", data);
      } else if (channel === "session:ended") {
        // Interview session ended
        io.to("proctoring-monitor").emit("session-status-update", {
          sessionId: data.sessionId,
          status: "completed",
          type: "interview"
        });
      } else if (channel === "coding-session:started") {
        // Coding session started
        io.to("proctoring-monitor").emit("coding-session-started", data);
      } else if (channel === "coding-session:finished") {
        // Coding session finished
        io.to("proctoring-monitor").emit("session-status-update", {
          sessionId: data.sessionId,
          status: data.status || "submitted",
          type: "coding"
        });
      } else if (channel === "ai.session.update") {
        if (data.roomId) {
          // Push to all participants in the room (recruiters observing see live state)
          io.to(data.roomId).emit("ai:session-update", data);
        }
      }
    } catch (err) {
      logger.error(`Failed to handle Redis message on channel ${channel}`, err);
    }
  });

  io.on("connection", (socket: Socket) => {
    logger.info(`Client connected: ${socket.id}`);

    // ─── Join room ───
    socket.on("join-room", async (payload: { roomId: string; userId?: string; displayName: string; role?: string }) => {
      const authUser = socket.data.authUser as SocketAuthUser | undefined;
      const { roomId } = payload;

      if (!authUser) {
        socket.emit("auth-error", { error: "Authentication required" });
        return;
      }

      const roomAccess = await loadRoomAccess(roomId);
      if (!roomAccess) {
        socket.emit("auth-error", { error: "Room not found" });
        return;
      }

      const isCandidate = Boolean(authUser.candidateId);
      if (isCandidate && authUser.candidateId !== roomAccess.candidate_id) {
        socket.emit("auth-error", { error: "You are not a participant in this interview" });
        return;
      }

      if (!isCandidate && !hasAnyPermission(authUser, STAFF_ROOM_PERMISSIONS)) {
        socket.emit("auth-error", { error: "Insufficient permissions" });
        return;
      }

      const userId = authUser.candidateId || authUser.userId;
      const displayName =
        payload.displayName?.trim() ||
        authUser.email ||
        (isCandidate ? "Candidate" : "Interviewer");
      const role = isCandidate ? "candidate" : (payload.role || authUser.roles?.[0] || "interviewer");

      socket.join(roomId);
      socket.data.roomId = roomId;
      socket.data.userId = userId;
      socket.data.displayName = displayName;
      socket.data.isObserver = false;

      // Track in room state
      const room = ensureRoom(roomId);
      room.participants.set(socket.id, { userId, displayName, role });

      // Broadcast participant list to all in room
      const participantList = Array.from(room.participants.entries()).map(([sid, p]) => ({
        socketId: sid, ...p,
      }));

      socket.to(roomId).emit("user-joined", {
        socketId: socket.id, userId, displayName, role,
      });

      socket.emit("room-state", {
        participants: participantList,
        recording: room.recording,
      });

      // Store in Redis for cross-instance tracking
      await redis.hset(`room:${roomId}:participants`, socket.id, JSON.stringify({ userId, displayName, role }));

      logger.info(`${displayName} (${socket.id}) joined room ${roomId}`);
    });

    // ─── WebRTC signaling ───
    socket.on("offer", (payload: { roomId: string; targetId: string; sdp: unknown }) => {
      io.to(payload.targetId).emit("offer", {
        sdp: payload.sdp,
        senderId: socket.id,
        displayName: socket.data.displayName,
      });
    });

    socket.on("answer", (payload: { roomId: string; targetId: string; sdp: unknown }) => {
      io.to(payload.targetId).emit("answer", {
        sdp: payload.sdp,
        senderId: socket.id,
      });
    });

    socket.on("ice-candidate", (payload: { roomId: string; targetId: string; candidate: unknown }) => {
      io.to(payload.targetId).emit("ice-candidate", {
        candidate: payload.candidate,
        senderId: socket.id,
      });
    });

    // ─── Screen sharing ───
    socket.on("screen-share-started", (payload: { roomId: string }) => {
      socket.to(payload.roomId).emit("screen-share-started", {
        socketId: socket.id,
        displayName: socket.data.displayName,
      });
      logger.info(`${socket.data.displayName} started screen sharing in ${payload.roomId}`);
    });

    socket.on("screen-share-stopped", (payload: { roomId: string }) => {
      socket.to(payload.roomId).emit("screen-share-stopped", {
        socketId: socket.id,
      });
    });

    // ─── Chat messages ───
    socket.on("chat-message", (payload: { roomId: string; message: string }) => {
      const msg = {
        senderId: socket.id,
        displayName: socket.data.displayName,
        message: payload.message,
        timestamp: new Date().toISOString(),
      };
      io.to(payload.roomId).emit("chat-message", msg);
    });

    // ─── Recording control ───
    socket.on("recording-start", async (payload: { roomId: string }) => {
      const room = rooms.get(payload.roomId);
      if (room) {
        room.recording = true;
        room.startedAt = new Date();
      }
      io.to(payload.roomId).emit("recording-status", { recording: true });
      logger.info(`Recording started in ${payload.roomId}`);
    });

    socket.on("recording-stop", async (payload: { roomId: string }) => {
      const room = rooms.get(payload.roomId);
      if (room) room.recording = false;
      io.to(payload.roomId).emit("recording-status", { recording: false });
      logger.info(`Recording stopped in ${payload.roomId}`);
    });

    // ─── Media state ───
    socket.on("media-state", (payload: { roomId: string; audio: boolean; video: boolean }) => {
      socket.to(payload.roomId).emit("media-state", {
        socketId: socket.id,
        audio: payload.audio,
        video: payload.video,
      });
    });

    // ─── Hand raise ───
    socket.on("hand-raise", (payload: { roomId: string; raised: boolean }) => {
      io.to(payload.roomId).emit("hand-raise", {
        socketId: socket.id,
        displayName: socket.data.displayName,
        raised: payload.raised,
      });
    });

    // ─── Observe room (read-only mode for monitoring dashboard) ───
    socket.on("observe-room", async (payload: { roomId: string; userId?: string; displayName: string }) => {
      const authUser = socket.data.authUser as SocketAuthUser | undefined;
      const { roomId } = payload;

      if (!authUser) {
        socket.emit("auth-error", { error: "Authentication required" });
        return;
      }

      if (authUser.candidateId || !hasAnyPermission(authUser, STAFF_ROOM_PERMISSIONS)) {
        socket.emit("auth-error", { error: "Insufficient permissions" });
        return;
      }

      const roomAccess = await loadRoomAccess(roomId);
      if (!roomAccess) {
        socket.emit("auth-error", { error: "Room not found" });
        return;
      }

      const userId = authUser.userId;
      const displayName = payload.displayName?.trim() || authUser.email || "Observer";

      socket.join(roomId);
      socket.data.roomId = roomId;
      socket.data.userId = userId;
      socket.data.displayName = displayName;
      socket.data.isObserver = true;

      const room = ensureRoom(roomId);
      room.observers.set(socket.id, { userId, displayName });

      // Send current room state to observer (participants only, not other observers)
      const participantList = Array.from(room.participants.entries()).map(([sid, p]) => ({
        socketId: sid, ...p,
      }));

      socket.emit("room-state", {
        participants: participantList,
        recording: room.recording,
      });

      // Tell actual participants to create one-way peer connections to observer
      for (const [pSid] of room.participants) {
        io.to(pSid).emit("observer-joined", {
          socketId: socket.id, userId, displayName,
        });
      }

      logger.info(`Observer ${displayName} (${socket.id}) observing room ${roomId}`);
    });

    // ─── AI Interview: observer subscribes to session state ───
    socket.on("ai:observe-session", (payload: { roomId: string; sessionId: string }) => {
      if (!socket.data.authUser) {
        socket.emit("auth-error", { error: "Authentication required" });
        return;
      }
      socket.join(payload.roomId);
      socket.data.roomId = payload.roomId;
      logger.info(`${socket.data.displayName || socket.id} observing AI session ${payload.sessionId}`);
    });

    // ─── Proctoring Monitor: Join the global feed ───
    socket.on("join-proctoring-monitor", () => {
      const authUser = socket.data.authUser as SocketAuthUser | undefined;
      if (!authUser || authUser.candidateId || !hasAnyPermission(authUser, MONITOR_PERMISSIONS)) {
        socket.emit("auth-error", { error: "Insufficient permissions" });
        return;
      }
      socket.join("proctoring-monitor");
      logger.info(`Recruiter ${socket.data.displayName || socket.id} joined global proctoring monitor`);
    });

    // ─── Disconnect ───
    socket.on("disconnect", async () => {
      const roomId = socket.data.roomId;
      if (roomId) {
        const room = rooms.get(roomId);
        if (room) {
          if (socket.data.isObserver) {
            room.observers.delete(socket.id);
            // Notify participants to clean up peer connections to this observer
            for (const [pSid] of room.participants) {
              io.to(pSid).emit("observer-left", { socketId: socket.id });
            }
          } else {
            room.participants.delete(socket.id);
            socket.to(roomId).emit("user-left", {
              socketId: socket.id,
              displayName: socket.data.displayName,
            });
            await redis.hdel(`room:${roomId}:participants`, socket.id).catch(() => {});
          }

          if (room.participants.size === 0 && room.observers.size === 0) {
            rooms.delete(roomId);
          }
        }
      }

      logger.info(`Client disconnected: ${socket.id} (${socket.data.displayName || "unknown"})`);
    });
  });

  logger.info("WebRTC signaling server registered");
}

