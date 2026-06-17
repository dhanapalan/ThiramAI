import { Router, Request, Response } from "express";
import { db, redis } from "../index";
import { logger } from "../logger";
import { finalizeSession } from "./voice-interview";

export const vapiWebhookRouter = Router();

/**
 * Vapi Webhook Handler
 * 
 * Target: POST /voice-interview/vapi-webhook
 * 
 * Vapi sends various events. We are primarily interested in 'end-of-call-report'
 * which contains the full transcript, summary, and recording URL.
 */
vapiWebhookRouter.post("/", async (req: Request, res: Response) => {
  const { message } = req.body;

  if (!message) {
    return res.status(400).json({ error: "Missing message in webhook body" });
  }

  const { type, call, transcript, summary, recordingUrl } = message;

  logger.info(`Vapi webhook received: ${type}`, { callId: call?.id });

  // ── Handle End of Call Report ──────────────────────────────────────────────
  if (type === "end-of-call-report") {
    try {
      // Find the session associated with this Vapi call.
      // metadata is preferred, fallback to customer extension
      const sessionId = message.call?.assistant?.metadata?.sessionId || 
                        message.call?.customer?.extension;

      if (!sessionId) {
        logger.warn("Vapi webhook: No sessionId found in metadata/extension", { callId: message.call?.id });
        return res.status(200).send();
      }

      logger.info(`Processing end-of-call for session: ${sessionId}`);

      const reportData = {
        transcript: message.transcript,
        summary: message.summary,
        recordingUrl: message.recordingUrl,
        vapiCallId: message.call?.id,
        duration: message.call?.duration,
        endedReason: message.endedReason,
        source: "vapi"
      };

      // 1. Update session status
      await db.query(
        `UPDATE ai_voice_sessions 
         SET status = 'completed',
             report = COALESCE(report, '{}'::jsonb) || $1::jsonb,
             completed_at = NOW(),
             updated_at = NOW()
         WHERE id = $2`,
        [JSON.stringify(reportData), sessionId]
      );

      // 2. Publish event to Redis
      await redis.publish("ai.session.update", JSON.stringify({
        sessionId,
        event: "session_completed",
        status: "completed"
      }));

      // 3. Trigger final evaluation pipeline
      // Fetch session details first to get role, answers, etc.
      const { rows: [session] } = await db.query(
        `SELECT s.*, j.title as role, j.requirements as skills
         FROM ai_voice_sessions s
         JOIN jobs j ON j.id = s.job_id
         WHERE s.id = $1`,
        [sessionId]
      );

      if (session) {
        await finalizeSession(sessionId, {
          role: session.role,
          answers: session.answers || [],
          transcript: message.transcript,
          resumeScore: session.resume_score,
          experience: session.experience,
          skills: session.skills,
          // Used to backfill answers/avg scores/current_index from the
          // transcript when this is a Vapi-only session (answers === []).
          questions: session.questions || [],
        });
        logger.info(`Session ${sessionId} finalized via Vapi webhook.`);
      }
      
      return res.status(200).json({ status: "success" });
    } catch (err) {
      logger.error("Error processing Vapi webhook", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  // Acknowledge other event types but do nothing
  res.status(200).send();
});
