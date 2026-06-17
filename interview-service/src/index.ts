import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.join(__dirname, "../../.env") });

import express, { Request, Response } from "express";
import http from "http";
import cors from "cors";
import { Server as SocketIOServer } from "socket.io";
import { Pool } from "pg";
import Redis from "ioredis";
import { logger } from "./logger";
import { registerSignaling } from "./signaling";
import { authenticate, requireAnyPermission } from "./middleware/auth";
import { schedulingRouter } from "./routes/scheduling";
import { calendarRouter } from "./routes/calendar";
import { sessionsRouter } from "./routes/sessions";
import { voiceInterviewRouter } from "./routes/voice-interview";
import { slotsRouter } from "./routes/slots";
import { evaluationRouter } from "./routes/evaluation";
import { vapiWebhookRouter } from "./routes/vapi-webhook";
import { startAiEvalWorker } from "./queues/ai-eval.queue";

const app = express();
const server = http.createServer(app);

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",").map((o) => o.trim());
const io = new SocketIOServer(server, {
  cors: { origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : false },
});

const PORT = process.env.PORT || 5000;

// --------------- Postgres pool ---------------
export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
});

// --------------- Redis client ---------------
export const redis = new Redis(process.env.REDIS_URL || "redis://redis:6379");

// --------------- Middleware ---------------
// Strict CORS — no wildcard fallback in production
app.use(cors({ origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : false, credentials: true }));
app.use(express.json());

// --------------- Health check ---------------
app.get("/health", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "ok", service: "interview-service" });
  } catch {
    res.status(503).json({ status: "degraded" });
  }
});

// --------------- REST routes ---------------
// Interview scheduling (CRUD, reschedule, cancel, panel, feedback)
app.use(
  "/interviews",
  authenticate,
  requireAnyPermission(
    "schedule_interview", "conduct_interview", "view_interviews",
    "conduct_external_interview", "view_assigned_interviews", "edit_interview", "cancel_interview"
  ),
  schedulingRouter
);

// Calendar / availability management
app.use(
  "/calendar",
  authenticate,
  requireAnyPermission("manage_availability", "view_calendar", "schedule_interview"),
  calendarRouter
);

// ─── Session room lookup: accessible to both recruiter staff AND candidates ───
// Must be registered before the guarded /sessions block so it is matched first.
app.get(
  "/sessions/room/:roomId",
  authenticate,
  async (req: Request, res: Response) => {
    const user = req.user!;
    const hasRecruiterAccess = [
      "conduct_interview",
      "conduct_external_interview",
      "view_interviews",
    ].some((p) => user.permissions?.includes(p));

    // Allow if recruiter/interviewer OR a candidate (ownership checked below)
    if (!hasRecruiterAccess && !user.candidateId) {
      logger.warn(
        `Room access denied for ${user.email}: not a recruiter or candidate`
      );
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }

    try {
      const { rows: [session] } = await db.query(
        `SELECT s.id, s.interview_id, s.room_id, s.status, i.title, i.scheduled_at,
           i.candidate_id, i.job_id, i.interview_type, i.duration, i.company_id,
           c.first_name || ' ' || c.last_name AS "candidateName",
           comp.name AS "companyName",
           j.title AS "jobTitle"
         FROM interview_sessions s
         JOIN interviews i ON i.id = s.interview_id
         LEFT JOIN companies comp ON comp.id = i.company_id
         LEFT JOIN candidates c ON c.id = i.candidate_id
         LEFT JOIN jobs j ON j.id = i.job_id
         WHERE s.room_id = $1`,
        [req.params.roomId]
      );

      if (!session) {
        res.status(404).json({ error: "Room not found" });
        return;
      }

      // Candidate can only join their own interview room
      if (user.candidateId && user.candidateId !== session.candidate_id) {
        logger.warn(
          `Candidate ${user.candidateId} attempted to join room belonging to candidate ${session.candidate_id}`
        );
        res.status(403).json({ error: "You are not a participant in this interview" });
        return;
      }

      const { rows: csRows } = await db.query(
        `SELECT ai_settings FROM company_settings WHERE company_id = $1`,
        [session.company_id]
      ).catch(() => ({ rows: [] as any[] }));
      const vapiPublicKey = csRows[0]?.ai_settings?.vapi_public_key || null;

      res.json({ ...session, vapiPublicKey });
    } catch (err) {
      logger.error("Get room error", err);
      res.status(500).json({ error: "Failed to get room" });
    }
  }
);

// Video sessions (all other session operations — recruiter/interviewer only)
app.use(
  "/sessions",
  authenticate,
  requireAnyPermission("conduct_interview", "conduct_external_interview", "view_interviews"),
  sessionsRouter
);

// Voice AI interview (questions, evaluate, report, TTS, STT, resume-score)
// Candidates access this without staff-level RBAC; auth is handled at the
// api-gateway level for the /api/voice-interview proxy route.
app.use("/voice-interview", voiceInterviewRouter);

// Candidate scheduling slots
// Recruiter routes apply authenticate + requireAnyPermission internally.
// Candidate routes (available/:token, book, respond) use candidateFromToken internally.
// No outer auth guard — each route owns its own middleware.
app.use("/slots", slotsRouter);

// AI evaluation pipeline (Phase 6)
// Auth is handled inside the router (authenticate + requireAnyPermission).
app.use("/evaluation", evaluationRouter);

// Vapi webhook for end-of-call persistence
app.use("/voice-interview/vapi-webhook", vapiWebhookRouter);

// --------------- Queue workers ---------------
startAiEvalWorker();

// --------------- Auto-start scheduler ---------------
// Every 60 seconds: auto-start sessions whose scheduled_at has passed
setInterval(async () => {
  try {
    const { rows: overdue } = await db.query(`
      SELECT s.id AS session_id, s.interview_id, s.room_id
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      WHERE s.status = 'scheduled'
        AND i.scheduled_at <= NOW()
    `);

    for (const row of overdue) {
      try {
        await db.query(`
          UPDATE interview_sessions
          SET status = 'in_progress', start_time = NOW()
          WHERE id = $1 AND status = 'scheduled'
        `, [row.session_id]);

        await db.query(`
          UPDATE interviews SET status = 'in_progress', updated_at = NOW()
          WHERE id = $1
        `, [row.interview_id]);

        const { rows: [sessionDetail] } = await db.query(`
          SELECT s.id, i.title, i.interview_type,
                 c.first_name || ' ' || c.last_name AS "candidateName",
                 c.email AS "candidateEmail"
          FROM interview_sessions s
          JOIN interviews i ON i.id = s.interview_id
          LEFT JOIN candidates c ON c.id = i.candidate_id
          WHERE s.id = $1
        `, [row.session_id]);

        await redis.publish("session:started", JSON.stringify({
          sessionId: row.session_id, 
          interviewId: row.interview_id, 
          roomId: row.room_id,
          title: sessionDetail?.title,
          candidateName: sessionDetail?.candidateName,
          candidateEmail: sessionDetail?.candidateEmail,
          type: sessionDetail?.interview_type
        }));

        logger.info(`Auto-started session ${row.session_id} for interview ${row.interview_id}`);
      } catch (err) {
        logger.error(`Failed to auto-start session ${row.session_id}`, err);
      }
    }
  } catch (err) {
    logger.error("Auto-start scheduler error", err);
  }
}, 60_000);

// --------------- Auto-complete / no-show scheduler ---------------
// Every 60 seconds: resolve interviews whose scheduled time + duration (plus
// a grace period) has fully elapsed but were left "in_progress" (or never
// started). Marks them "completed" if there's evidence someone attended,
// otherwise "no_show".
const AUTO_RESOLVE_GRACE_MINUTES = 15;

setInterval(async () => {
  try {
    // Interviews that have a session row stuck in 'scheduled' or 'in_progress'
    const { rows: overdue } = await db.query(`
      SELECT s.id AS session_id, s.interview_id, s.room_id, s.status AS session_status,
             i.interview_type, i.title,
             c.first_name || ' ' || c.last_name AS "candidateName",
             c.email AS "candidateEmail"
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      WHERE s.status IN ('scheduled', 'in_progress')
        AND i.scheduled_at + (COALESCE(i.duration, 60) + $1) * INTERVAL '1 minute' <= NOW()
    `, [AUTO_RESOLVE_GRACE_MINUTES]);

    for (const row of overdue) {
      try {
        let attended = false;

        if (row.interview_type === "ai") {
          const { rows: [aiSession] } = await db.query(`
            SELECT status, jsonb_array_length(answers) AS answer_count
            FROM ai_voice_sessions
            WHERE interview_id = $1
            ORDER BY created_at DESC
            LIMIT 1
          `, [row.interview_id]);
          attended = !!aiSession &&
            (aiSession.status === "completed" ||
             aiSession.status === "active" ||
             aiSession.status === "paused" ||
             Number(aiSession.answer_count) > 0);
        } else {
          const { rows: [participant] } = await db.query(`
            SELECT 1 FROM session_participants
            WHERE session_id = $1 AND joined_at IS NOT NULL
            LIMIT 1
          `, [row.session_id]);
          attended = !!participant;
        }

        const newStatus = attended ? "completed" : "no_show";

        await db.query(`
          UPDATE interview_sessions
          SET status = $1::session_status, end_time = COALESCE(end_time, NOW())
          WHERE id = $2
        `, [newStatus, row.session_id]);

        await db.query(`
          UPDATE interviews SET status = $1, updated_at = NOW()
          WHERE id = $2
        `, [newStatus, row.interview_id]);

        await redis.publish("session:auto-resolved", JSON.stringify({
          sessionId: row.session_id,
          interviewId: row.interview_id,
          roomId: row.room_id,
          title: row.title,
          candidateName: row.candidateName,
          candidateEmail: row.candidateEmail,
          status: newStatus,
        }));

        logger.info(`Auto-resolved session ${row.session_id} for interview ${row.interview_id} -> ${newStatus}`);
      } catch (err) {
        logger.error(`Failed to auto-resolve session ${row.session_id}`, err);
      }
    }

    // Interviews with no session row at all (e.g. AI interviews scheduled but
    // never started) that are still "scheduled"/"in_progress" past their window.
    const { rows: orphaned } = await db.query(`
      SELECT i.id AS interview_id, i.interview_type
      FROM interviews i
      LEFT JOIN interview_sessions s ON s.interview_id = i.id
      WHERE s.id IS NULL
        AND i.status IN ('scheduled', 'pending', 'in_progress')
        AND i.scheduled_at + (COALESCE(i.duration, 60) + $1) * INTERVAL '1 minute' <= NOW()
    `, [AUTO_RESOLVE_GRACE_MINUTES]);

    for (const row of orphaned) {
      try {
        let attended = false;

        if (row.interview_type === "ai") {
          const { rows: [aiSession] } = await db.query(`
            SELECT status, jsonb_array_length(answers) AS answer_count
            FROM ai_voice_sessions
            WHERE interview_id = $1
            ORDER BY created_at DESC
            LIMIT 1
          `, [row.interview_id]);
          attended = !!aiSession &&
            (aiSession.status === "completed" || Number(aiSession.answer_count) > 0);
        }

        const newStatus = attended ? "completed" : "no_show";

        await db.query(`
          UPDATE interviews SET status = $1, updated_at = NOW()
          WHERE id = $2
        `, [newStatus, row.interview_id]);

        logger.info(`Auto-resolved interview ${row.interview_id} (no session) -> ${newStatus}`);
      } catch (err) {
        logger.error(`Failed to auto-resolve interview ${row.interview_id}`, err);
      }
    }
  } catch (err) {
    logger.error("Auto-complete scheduler error", err);
  }
}, 60_000);

// --------------- WebRTC signaling via Socket.IO ---------------
registerSignaling(io);

// --------------- Start ---------------
server.listen(PORT, () => {
  logger.info(`Interview Service listening on port ${PORT}`);
});
