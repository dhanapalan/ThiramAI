/**
 * Resume Parse Queue — BullMQ
 *
 * Enqueued by: POST /candidates/:id/resumes (after file upload)
 * Worker: calls ai-services /resume/parse with retry + exponential backoff
 */

import { Queue, Worker, Job } from "bullmq";
import { logger } from "../logger";
import { db } from "../db";

// --------------- Connection options ---------------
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
export interface ResumeParseJobData {
  resumeId: string;
  candidateId: string;
  fileUrl: string;
  jobId?: string;          // present when uploaded for a specific job
  applicationId?: string;  // present when an application already exists
}

// --------------- Queue ---------------
export const resumeParseQueue = new Queue<ResumeParseJobData>("resume-parse", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  },
});

// --------------- Worker factory ---------------
export function startResumeParseWorker(): Worker<ResumeParseJobData> {
  const AI_SERVICES_URL =
    process.env.AI_SERVICE_URL || process.env.AI_SERVICES_URL || "http://ai-services:8000";

  const worker = new Worker<ResumeParseJobData>(
    "resume-parse",
    async (job: Job<ResumeParseJobData>) => {
      const { resumeId, candidateId, fileUrl, jobId, applicationId } = job.data;

      logger.info("[resume-parse] Processing", {
        jobId: job.id, resumeId, candidateId, attempt: job.attemptsMade + 1,
      });

      // ── 1. Parse resume ──────────────────────────────────────────────────────
      const parseBody: Record<string, string> = { resumeId, candidateId, fileUrl };
      if (jobId) parseBody.jobId = jobId;

      const parseRes = await fetch(`${AI_SERVICES_URL}/resume/parse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parseBody),
      });
      if (!parseRes.ok) {
        const text = await parseRes.text().catch(() => "");
        throw new Error(`ai-services /resume/parse returned ${parseRes.status}: ${text}`);
      }
      const parseResult = await parseRes.json() as any;
      logger.info("[resume-parse] Parse successful", { 
        resumeId, 
        skillsCount: parseResult.metadata?.skillsCount,
        experienceCount: parseResult.metadata?.experienceCount 
      });

      // ── 2. Score against job (if jobId provided) ─────────────────────────────
      if (!jobId) {
        logger.info("[resume-parse] No jobId — skipping scoring", { resumeId });
        return parseResult;
      }

      // Wait for parsing-service to finish parsing before scoring starts
      // (parsing runs async; give it 15s head start before we trigger match)
      await new Promise((r) => setTimeout(r, 15_000));

      // Trigger async AI scoring
      await fetch(`${AI_SERVICES_URL}/match/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId, jobId }),
      }).catch((e) => logger.warn("[resume-parse] Score trigger failed", { error: e.message }));

      // Poll for score (up to 60 s with 5-second intervals)
      let overallScore: number | null = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((r) => setTimeout(r, 5_000));
        const scoreRes = await fetch(
          `${AI_SERVICES_URL}/match/score/${candidateId}/${jobId}`
        ).catch(() => null);
        if (scoreRes?.ok) {
          const scoreData = await scoreRes.json().catch(() => null) as Record<string, unknown> | null;
          if (scoreData?.overall_score != null) {
            overallScore = parseFloat(scoreData.overall_score as string);
            logger.info("[resume-parse] Score received", { candidateId, jobId, overallScore });

            // Persist the score to the database so it shows up in the recruiter portal
            const dimScores = (scoreData.dimension_scores as Record<string, unknown>) ?? {};
            await db.query(
              `INSERT INTO candidate_job_scores
                 (candidate_id, job_id, overall_score, education_score, semantic_score,
                  dimension_scores, score_breakdown, scored_by, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'engine', NOW())
               ON CONFLICT (candidate_id, job_id) DO UPDATE
                 SET overall_score      = EXCLUDED.overall_score,
                     education_score    = EXCLUDED.education_score,
                     semantic_score     = EXCLUDED.semantic_score,
                     dimension_scores   = EXCLUDED.dimension_scores,
                     score_breakdown    = EXCLUDED.score_breakdown,
                     scored_by          = EXCLUDED.scored_by,
                     updated_at         = NOW()`,
              [
                candidateId,
                jobId,
                overallScore,
                parseFloat(scoreData.education_score as string || "0"),
                parseFloat(scoreData.semantic_score  as string || "0"),
                JSON.stringify(dimScores),
                JSON.stringify(scoreData.score_breakdown ?? dimScores),
              ]
            ).catch(e => logger.error("[resume-parse] Failed to persist score", { error: e.message }));

            break;
          }
        }
      }

      if (overallScore === null) {
        logger.warn("[resume-parse] Score not available after 60s", { candidateId, jobId });
        return parseResult;
      }

      // ── 3. Check stage config for auto-advance ───────────────────────────────
      const { rows: stages } = await db.query(
        `SELECT id, stage_name, stage_order, stage_type, pass_threshold, auto_advance
         FROM interview_stage_configs
         WHERE job_id = $1 AND is_active = TRUE
         ORDER BY stage_order ASC
         LIMIT 2`,
        [jobId]
      );

      if (!stages.length) {
        logger.info("[resume-parse] No stage config — skipping auto-advance", { jobId });
        return parseResult;
      }

      const screeningStage = stages[0];
      const passed = overallScore >= parseFloat(screeningStage.pass_threshold ?? 60);

      logger.info("[resume-parse] Scoring decision", {
        candidateId, jobId, overallScore,
        pass_threshold: screeningStage.pass_threshold,
        passed,
        auto_advance: screeningStage.auto_advance,
      });

      // Resolve applicationId if not passed in
      let appId = applicationId;
      if (!appId) {
        const { rows: appRows } = await db.query(
          `SELECT id FROM applications WHERE candidate_id = $1 AND job_id = $2 ORDER BY applied_at DESC LIMIT 1`,
          [candidateId, jobId]
        );
        appId = appRows[0]?.id;
      }

      if (!appId) {
        logger.warn("[resume-parse] No application found for auto-advance", { candidateId, jobId });
        return parseResult;
      }

      // Record screening stage progress
      await db.query(
        `INSERT INTO application_stage_progress
           (application_id, stage_config_id, status, score, passed, attempt_number, completed_at)
         VALUES ($1, $2, $3, $4, $5, 1, NOW())
         ON CONFLICT (application_id, stage_config_id, attempt_number) DO UPDATE
           SET status = EXCLUDED.status, score = EXCLUDED.score, passed = EXCLUDED.passed, completed_at = NOW()`,
        [appId, screeningStage.id, passed ? "passed" : "failed", overallScore, passed]
      );

      if (!passed) {
        // Mark application as screened out
        await db.query(
          `UPDATE applications SET status = 'rejected', updated_at = NOW() WHERE id = $1`,
          [appId]
        );
        logger.info("[resume-parse] Candidate screened out", { candidateId, jobId, overallScore });
        return parseResult;
      }

      // ── 4. Auto-advance to next pipeline stage ───────────────────────────────
      if (screeningStage.auto_advance && stages.length > 1) {
        const nextStage = stages[1];

        // Resolve the pipeline stage name for the next interview stage type
        const stageTypeToName: Record<string, string> = {
          ai_interview: "screening",
          coding_assessment: "assessment",
          manual_interview: "interview",
          hr_round: "interview",
        };
        const pipelineStageName = stageTypeToName[nextStage.stage_type] ?? "screening";

        // Get the job's company_id
        const { rows: jobMeta } = await db.query(
          `SELECT company_id FROM jobs WHERE id = $1`, [jobId]
        );
        const companyId = jobMeta[0]?.company_id;

        if (companyId) {
          const { rows: pStage } = await db.query(
            `SELECT id FROM pipeline_stages WHERE company_id = $1 AND name = $2 LIMIT 1`,
            [companyId, pipelineStageName]
          );
          if (pStage.length) {
            await db.query(
              `UPDATE candidate_pipeline SET stage_id = $1, entered_at = NOW(), updated_at = NOW()
               WHERE application_id = $2`,
              [pStage[0].id, appId]
            );
          }
        }

        // Update application status
        const statusMap: Record<string, string> = {
          ai_interview: "screening",
          coding_assessment: "screening",
          manual_interview: "interviewing",
          hr_round: "interviewing",
        };
        await db.query(
          `UPDATE applications SET status = $1, updated_at = NOW() WHERE id = $2`,
          [statusMap[nextStage.stage_type] ?? "screening", appId]
        );

        // Record next stage progress as invited
        await db.query(
          `INSERT INTO application_stage_progress
             (application_id, stage_config_id, status, attempt_number, invited_at)
           VALUES ($1, $2, 'invited', 1, NOW())
           ON CONFLICT DO NOTHING`,
          [appId, nextStage.id]
        );

        logger.info("[resume-parse] Auto-advanced to next stage", {
          candidateId, jobId, nextStage: nextStage.stage_name,
        });
      } else if (!screeningStage.auto_advance) {
        // Passed but needs recruiter review
        await db.query(
          `UPDATE applications SET status = 'screening', updated_at = NOW() WHERE id = $1`,
          [appId]
        );
        logger.info("[resume-parse] Passed screening — awaiting recruiter approval", { candidateId });
      }

      return parseResult;
    },
    { connection, concurrency: 3 }
  );

  worker.on("failed", (job, err) => {
    logger.error("[resume-parse] Job permanently failed", {
      jobId: job?.id,
      resumeId: job?.data?.resumeId,
      attempts: job?.attemptsMade,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("[resume-parse] Worker error", { error: err.message });
  });

  logger.info("[resume-parse] Worker started");
  return worker;
}
