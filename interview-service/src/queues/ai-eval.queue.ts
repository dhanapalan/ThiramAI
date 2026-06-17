/**
 * AI Evaluation Queue — BullMQ
 *
 * Enqueued by: POST /evaluation/run
 * Worker: calls ai-services /eval/pipeline, then publishes evaluation.complete
 *         Redis event so notification-service can notify recruiters.
 */

import { Queue, Worker, Job } from "bullmq";
import Redis from "ioredis";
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

// Dedicated publisher — workers need their own Redis connection
const redisPub = new Redis(process.env.REDIS_URL || "redis://redis:6379");
redisPub.on("error", (err) => logger.error("[ai-eval] Redis pub error", { error: err.message }));

// --------------- Job type ---------------
export interface AiEvalJobData {
  candidateId: string;
  jobId: string;
  applicationId?: string;
  interviewId?: string;
  aiSessionId?: string;
  resumeWeight: number;
  interviewWeight: number;
}

// --------------- Queue ---------------
export const aiEvalQueue = new Queue<AiEvalJobData>("ai-eval", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 3_000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 200 },
  },
});

// --------------- Worker factory ---------------
export function startAiEvalWorker(): Worker<AiEvalJobData> {
  const AI_SERVICES_URL =
    process.env.AI_SERVICES_URL || "http://ai-services:8000";

  const worker = new Worker<AiEvalJobData>(
    "ai-eval",
    async (job: Job<AiEvalJobData>) => {
      const {
        candidateId, jobId, applicationId, interviewId,
        aiSessionId, resumeWeight, interviewWeight,
      } = job.data;

      logger.info("[ai-eval] Running evaluation pipeline", {
        queueJobId: job.id,
        candidateId,
        jobId,
        attempt: job.attemptsMade + 1,
      });

      const res = await fetch(`${AI_SERVICES_URL}/eval/pipeline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidate_id: candidateId,
          job_id: jobId,
          application_id: applicationId ?? null,
          interview_id: interviewId ?? null,
          ai_session_id: aiSessionId ?? null,
          resume_weight: resumeWeight,
          interview_weight: interviewWeight,
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`ai-services /eval/pipeline returned ${res.status}: ${text}`);
      }

      const result = await res.json() as {
        final_eval_id: string;
        recommendation: string;
        recommendation_label: string;
        suggested_next_step: string;
        scores?: { final_score?: number };
      };

      // Publish event so notification-service emails the recruiters
      await redisPub.publish(
        "evaluation.complete",
        JSON.stringify({
          candidateId,
          jobId,
          applicationId,
          finalEvalId: result.final_eval_id,
          recommendation: result.recommendation,
          recommendationLabel: result.recommendation_label,
          finalScore: result.scores?.final_score,
          suggestedNextStep: result.suggested_next_step,
        })
      );

      logger.info("[ai-eval] Evaluation complete", {
        jobId: job.id,
        candidateId,
        recommendation: result.recommendation,
        finalScore: result.scores?.final_score,
      });

      return result;
    },
    { connection, concurrency: 2 }
  );

  worker.on("failed", (job, err) => {
    logger.error("[ai-eval] Job permanently failed", {
      jobId: job?.id,
      candidateId: job?.data?.candidateId,
      attempts: job?.attemptsMade,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("[ai-eval] Worker error", { error: err.message });
  });

  logger.info("[ai-eval] Worker started");
  return worker;
}
