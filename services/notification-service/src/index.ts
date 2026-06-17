import express from "express";
import { Pool } from "pg";
import Redis from "ioredis";
import { logger } from "./logger";
import { listenForEvents } from "./listeners";
import { startEmailWorker } from "./queues/email.queue";
import { notificationRouter } from "./routes/notifications";
import { authenticatePusherSocket } from "./realtime";

const app = express();
const PORT = process.env.PORT || 4007;

// --------------- Postgres pool ---------------
export const db = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@postgres:5432/thiram_ai",
});

// --------------- Redis subscriber ---------------
export const redis = new Redis(process.env.REDIS_URL || "redis://redis:6379");
export const redisSub = new Redis(process.env.REDIS_URL || "redis://redis:6379");

// --------------- Middleware ---------------
app.use(express.json());

// --------------- Health check ---------------
app.get("/health", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "ok", service: "notification-service" });
  } catch {
    res.status(503).json({ status: "degraded" });
  }
});

// --------------- Routes ---------------
app.use("/notifications", notificationRouter);

// --------------- Internal service-to-service email endpoint ---------------
// No auth — only reachable within the Docker network
app.post("/internal/email", async (req, res) => {
  const { to, subject, html, text } = req.body as {
    to?: string; subject?: string; html?: string; text?: string;
  };
  if (!to || !subject) {
    return res.status(400).json({ error: "to and subject are required" });
  }
  try {
    const { emailQueue } = await import("./queues/email.queue");
    await emailQueue.add("send", { to: to!, subject: subject!, html: html || "" });
    res.json({ queued: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    logger.error("Internal email queue error", { error: msg });
    res.status(500).json({ error: "Failed to queue email" });
  }
});

// --------------- Pusher channel auth ---------------
// Called by the Pusher JS SDK to authenticate private channels.
// The client sends: socket_id + channel_name + user identity via JWT.
app.post("/notifications/pusher-auth", (req, res) => {
  const { socket_id, channel_name, user_id, user_name } = req.body as {
    socket_id: string;
    channel_name: string;
    user_id?: string;
    user_name?: string;
  };

  if (!socket_id || !channel_name) {
    return res.status(400).json({ error: "socket_id and channel_name required" });
  }

  // Validate: a candidate may only subscribe to their own private channel
  if (channel_name.startsWith("private-candidate-") && user_id) {
    const expectedChannel = `private-candidate-${user_id}`;
    if (channel_name !== expectedChannel) {
      return res.status(403).json({ error: "Forbidden" });
    }
  }

  const authResponse = authenticatePusherSocket(
    socket_id,
    channel_name,
    user_id ? { id: user_id, name: user_name ?? "" } : undefined,
  );

  if (!authResponse) {
    return res.status(503).json({ error: "Pusher not configured" });
  }

  res.json(JSON.parse(authResponse));
});

// --------------- Event listeners ---------------
listenForEvents();

// --------------- Queue workers ---------------
startEmailWorker();

// --------------- Start ---------------
app.listen(PORT, () => {
  logger.info(`Notification Service listening on port ${PORT}`);
});
