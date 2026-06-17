/**
 * Email Queue — BullMQ
 *
 * Enqueued by: listeners.ts (interview events, evaluation complete, etc.)
 * Worker: sends email via nodemailer with retry + exponential backoff
 */

import { Queue, Worker, Job } from "bullmq";
import { sendEmail } from "../email";
import { logger } from "../logger";

function parseRedisUrl(url: string) {
  try {
    const u = new URL(url);
    return {
      host: u.hostname || "redis",
      port: parseInt(u.port || "6379", 10),
      ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    };
  } catch {
    return { host: "redis", port: 6379 };
  }
}

const connection = parseRedisUrl(process.env.REDIS_URL || "redis://redis:6379");

// --------------- Job type ---------------
export interface EmailJobData {
  to: string;
  subject: string;
  html: string;
  from?: string;
}

// --------------- Queue ---------------
export const emailQueue = new Queue<EmailJobData>("email", {
  connection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 500 },
  },
});

// --------------- Worker factory ---------------
export function startEmailWorker(): Worker<EmailJobData> {
  const worker = new Worker<EmailJobData>(
    "email",
    async (job: Job<EmailJobData>) => {
      const { to, subject, html, from } = job.data;

      logger.info("[email] Sending", {
        jobId: job.id,
        to,
        subject,
        attempt: job.attemptsMade + 1,
      });

      await sendEmail({ to, subject, html, from });
    },
    { connection, concurrency: 5 }
  );

  worker.on("failed", (job, err) => {
    logger.error("[email] Job permanently failed", {
      jobId: job?.id,
      to: job?.data?.to,
      subject: job?.data?.subject,
      attempts: job?.attemptsMade,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("[email] Worker error", { error: err.message });
  });

  logger.info("[email] Worker started");
  return worker;
}
