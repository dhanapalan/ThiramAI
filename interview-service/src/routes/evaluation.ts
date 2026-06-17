/**
 * Evaluation Routes — Phase 6
 *
 * POST /evaluation/run             — trigger full evaluation pipeline for candidate+job
 * GET  /evaluation/:candidateId/:jobId — get stored evaluation with answer breakdown
 * PATCH /evaluation/:candidateId/:jobId/override — recruiter manual override
 * GET  /evaluation/job/:jobId/rankings — ranked evaluation leaderboard for a job
 */

import { Router, Request, Response } from "express";
import { db } from "../index";
import { authenticate, requireAnyPermission } from "../middleware/auth";
import { aiEvalQueue } from "../queues/ai-eval.queue";

export const evaluationRouter = Router();

// ── Auth guard on all evaluation routes ─────────────────────────────────────
evaluationRouter.use(
  authenticate,
  requireAnyPermission("view_interviews", "schedule_interview", "conduct_interview", "view_candidates")
);

// ── POST /evaluation/run ──────────────────────────────────────────────────────
// Enqueues the evaluation pipeline (async). Returns 202 Accepted immediately.
// Poll GET /evaluation/:candidateId/:jobId until the result appears.
evaluationRouter.post("/run", async (req: Request, res: Response) => {
  const {
    candidateId, jobId, applicationId, interviewId,
    aiSessionId, resumeWeight, interviewWeight,
  } = req.body as {
    candidateId: string;
    jobId: string;
    applicationId?: string;
    interviewId?: string;
    aiSessionId?: string;
    resumeWeight?: number;
    interviewWeight?: number;
  };

  if (!candidateId || !jobId) {
    return res.status(400).json({ error: "candidateId and jobId are required" });
  }

  try {
    const job = await aiEvalQueue.add("evaluate", {
      candidateId,
      jobId,
      applicationId,
      interviewId,
      aiSessionId,
      resumeWeight: resumeWeight ?? 0.40,
      interviewWeight: interviewWeight ?? 0.60,
    });

    res.status(202).json({
      queued: true,
      queueJobId: job.id,
      message: "Evaluation queued. Poll GET /evaluation/:candidateId/:jobId for results.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(503).json({ error: "Failed to queue evaluation", detail: msg });
  }
});

// ── GET /evaluation/:candidateId/:jobId ───────────────────────────────────────
evaluationRouter.get("/:candidateId/:jobId", async (req: Request, res: Response) => {
  const { candidateId, jobId } = req.params;

  const { rows: [eval_row] } = await db.query(
    `SELECT cfe.*,
            c.first_name || ' ' || c.last_name AS candidate_name,
            c.email AS candidate_email,
            j.title AS job_title
     FROM candidate_final_evaluations cfe
     JOIN candidates c ON c.id = cfe.candidate_id
     JOIN jobs j ON j.id = cfe.job_id
     WHERE cfe.candidate_id = $1 AND cfe.job_id = $2`,
    [candidateId, jobId]
  );

  if (!eval_row) {
    return res.status(404).json({ error: "Evaluation not found. Run POST /evaluation/run first." });
  }

  // Fetch per-answer breakdown
  const { rows: answers } = await db.query(
    `SELECT question_index, question_text, answer_text, category,
            correctness, depth, clarity, overall, feedback, red_flags, evaluated_at
     FROM answer_evaluations
     WHERE final_eval_id = $1
     ORDER BY question_index`,
    [eval_row.id]
  );

  res.json({
    ...eval_row,
    answer_evaluations: answers,
    // Effective recommendation (override takes precedence)
    effective_recommendation: eval_row.override_recommendation ?? eval_row.recommendation,
    effective_label: eval_row.override_recommendation
      ? `${eval_row.override_recommendation} (overridden)`
      : eval_row.recommendation_label,
  });
});

// ── PATCH /evaluation/:candidateId/:jobId/override ────────────────────────────
evaluationRouter.patch(
  "/:candidateId/:jobId/override",
  requireAnyPermission("schedule_interview", "manage_jobs"),
  async (req: Request, res: Response) => {
    const { candidateId, jobId } = req.params;
    const { recommendation, reason } = req.body as {
      recommendation: "hire" | "hold" | "reject";
      reason: string;
    };
    const overriddenBy = (req as any).user?.userId;

    if (!["hire", "hold", "reject"].includes(recommendation)) {
      return res.status(400).json({ error: "recommendation must be hire | hold | reject" });
    }
    if (!reason?.trim()) {
      return res.status(400).json({ error: "reason is required for overrides" });
    }

    const { rows: [updated] } = await db.query(
      `UPDATE candidate_final_evaluations
       SET override_recommendation = $1,
           override_reason = $2,
           overridden_by = $3,
           overridden_at = NOW(),
           updated_at = NOW()
       WHERE candidate_id = $4 AND job_id = $5
       RETURNING id, override_recommendation, override_reason, overridden_at`,
      [recommendation, reason, overriddenBy, candidateId, jobId]
    );

    if (!updated) {
      return res.status(404).json({ error: "Evaluation not found" });
    }

    // Update application status to match override
    const statusMap: Record<string, string> = { hire: "offer", hold: "review", reject: "rejected" };
    const appRes = await db.query(
      `SELECT application_id FROM candidate_final_evaluations WHERE candidate_id = $1 AND job_id = $2`,
      [candidateId, jobId]
    );
    if (appRes.rows[0]?.application_id) {
      await db.query(
        `UPDATE applications SET status = $1, updated_at = NOW()
         WHERE id = $2 AND status NOT IN ('withdrawn','hired')`,
        [statusMap[recommendation], appRes.rows[0].application_id]
      );
    }

    res.json(updated);
  }
);

// ── GET /evaluation/job/:jobId/rankings ───────────────────────────────────────
evaluationRouter.get("/job/:jobId/rankings", async (req: Request, res: Response) => {
  const { jobId } = req.params;
  const limit = Math.min(parseInt(req.query.limit as string || "50"), 200);
  const rec = req.query.recommendation as string | undefined;

  const { rows } = await db.query(
    `SELECT
       cfe.id, cfe.candidate_id, cfe.job_id,
       c.first_name || ' ' || c.last_name AS candidate_name,
       c.email,
       cfe.final_score,
       cfe.resume_score,
       cfe.interview_score,
       cfe.technical_score,
       cfe.communication_score,
       cfe.recommendation,
       cfe.recommendation_label,
       cfe.override_recommendation,
       cfe.suggested_next_step,
       COALESCE(cfe.override_recommendation, cfe.recommendation) AS effective_recommendation,
       cfe.evaluated_at,
       RANK() OVER (ORDER BY cfe.final_score DESC) AS rank
     FROM candidate_final_evaluations cfe
     JOIN candidates c ON c.id = cfe.candidate_id
     WHERE cfe.job_id = $1
       ${rec && ["hire", "hold", "reject"].includes(rec) ? "AND COALESCE(cfe.override_recommendation, cfe.recommendation) = $2" : ""}
     ORDER BY cfe.final_score DESC
     LIMIT ${rec && ["hire", "hold", "reject"].includes(rec) ? "$3" : "$2"}`,
    rec && ["hire", "hold", "reject"].includes(rec) ? [jobId, rec, limit] : [jobId, limit]
  );

  res.json({
    jobId,
    total: rows.length,
    rankings: rows,
  });
});
