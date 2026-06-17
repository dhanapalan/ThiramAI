import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
  requireAnyPermission,
} from "../middleware/auth";
import { sendShortlistedEmail } from "../mailer";

export const pipelineRouter = Router();

pipelineRouter.use(authenticate);

// ───────── GET /pipeline/stages — list pipeline stages ─────────
pipelineRouter.get(
  "/stages",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const companyId = req.user!.companyId;

      // Return company-specific stages; fall back to global defaults only for
      // positions not already covered by a company-specific stage.
      const { rows } = await db.query(
        `SELECT DISTINCT ON (position) id, name, display, position, color, company_id
         FROM pipeline_stages
         WHERE company_id IS NULL OR company_id = $1
         ORDER BY position ASC, company_id NULLS LAST`,
        [companyId]
      );

      res.json(rows);
    } catch (err) {
      logger.error("List pipeline stages error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /pipeline/stages — create custom stage for company ─────────
pipelineRouter.post(
  "/stages",
  requirePermission("manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, display, position, color } = req.body;
      if (!name || !display) {
        res.status(400).json({ error: "name and display are required" });
        return;
      }

      const companyId = req.user!.companyId;
      if (!companyId) {
        res.status(400).json({ error: "No company associated with user" });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO pipeline_stages (company_id, name, display, position, color)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [companyId, name.trim().toLowerCase(), display, position ?? 99, color || null]
      );
      res.status(201).json(rows[0]);
    } catch (err: any) {
      if (err.code === "23505") {
        res.status(409).json({ error: "Stage already exists for this company" });
        return;
      }
      logger.error("Create pipeline stage error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /pipeline/board — kanban board view (all applications grouped by stage) ─────────
pipelineRouter.get(
  "/board",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { jobId } = req.query as Record<string, string>;
      const companyId = req.user!.companyId;

      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;

      // Company scoping
      if (!req.user!.roles.includes("admin") && companyId) {
        conditions.push(`j.company_id = $${idx++}`);
        params.push(companyId);
      }

      if (jobId) {
        conditions.push(`a.job_id = $${idx++}`);
        params.push(jobId);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

      const { rows } = await db.query(
        `SELECT cp.id AS pipeline_id,
                a.id AS application_id,
                c.id AS candidate_id,
                c.first_name, c.last_name, c.email,
                j.id AS job_id, j.title AS job_title,
                ps.id AS stage_id, ps.name AS stage_name, ps.display AS stage_display,
                ps.position AS stage_position, ps.color AS stage_color,
                cp.entered_at
         FROM candidate_pipeline cp
         JOIN applications a ON a.id = cp.application_id
         JOIN candidates c ON c.id = a.candidate_id
         JOIN jobs j ON j.id = a.job_id
         JOIN pipeline_stages ps ON ps.id = cp.stage_id
         ${where}
         ORDER BY ps.position ASC, cp.entered_at ASC`,
        params
      );

      // Group by stage for kanban view
      const stages = new Map<string, { stage: any; candidates: any[] }>();
      for (const r of rows) {
        const key = r.stage_id;
        if (!stages.has(key)) {
          stages.set(key, {
            stage: {
              id: r.stage_id,
              name: r.stage_name,
              display: r.stage_display,
              position: r.stage_position,
              color: r.stage_color,
            },
            candidates: [],
          });
        }
        stages.get(key)!.candidates.push({
          pipelineId: r.pipeline_id,
          applicationId: r.application_id,
          candidateId: r.candidate_id,
          firstName: r.first_name,
          lastName: r.last_name,
          email: r.email,
          jobId: r.job_id,
          jobTitle: r.job_title,
          enteredAt: r.entered_at,
        });
      }

      res.json(Array.from(stages.values()));
    } catch (err) {
      logger.error("Pipeline board error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /pipeline/:applicationId/move — move candidate to a new stage ─────────
pipelineRouter.patch(
  "/:applicationId/move",
  requirePermission("manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { stageId, notes } = req.body;
      if (!stageId) {
        res.status(400).json({ error: "stageId is required" });
        return;
      }

      // Verify application exists
      const { rows: appRows } = await db.query(
        `SELECT a.id, j.company_id
         FROM applications a JOIN jobs j ON j.id = a.job_id
         WHERE a.id = $1`,
        [req.params.applicationId]
      );
      if (appRows.length === 0) {
        res.status(404).json({ error: "Application not found" });
        return;
      }

      // Tenant isolation
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        appRows[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      // Verify stage exists
      const { rows: stageRows } = await db.query(
        "SELECT id FROM pipeline_stages WHERE id = $1",
        [stageId]
      );
      if (stageRows.length === 0) {
        res.status(404).json({ error: "Pipeline stage not found" });
        return;
      }

      // Get current stage
      const { rows: currentRows } = await db.query(
        "SELECT stage_id FROM candidate_pipeline WHERE application_id = $1",
        [req.params.applicationId]
      );
      const fromStageId = currentRows.length > 0 ? currentRows[0].stage_id : null;

      // Upsert pipeline position
      await db.query(
        `INSERT INTO candidate_pipeline (application_id, stage_id, entered_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (application_id)
         DO UPDATE SET stage_id = $2, updated_at = NOW()`,
        [req.params.applicationId, stageId]
      );

      // Record history
      await db.query(
        `INSERT INTO pipeline_history (application_id, from_stage_id, to_stage_id, changed_by, notes)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.applicationId, fromStageId, stageId, req.user!.userId, notes || null]
      );

      // Sync application status with pipeline stage name
      const { rows: stageInfo } = await db.query(
        "SELECT name FROM pipeline_stages WHERE id = $1",
        [stageId]
      );
      const stageNameToAppStatus: Record<string, string> = {
        applied: "applied",
        screening: "screening",
        interview: "interviewing",
        assessment: "interviewing",
        offer: "offered",
        hired: "hired",
        rejected: "rejected",
      };
      const mappedStatus = stageNameToAppStatus[stageInfo[0]?.name];
      if (mappedStatus) {
        await db.query(
          "UPDATE applications SET status = $1::application_status, updated_at = NOW() WHERE id = $2",
          [mappedStatus, req.params.applicationId]
        );

        // STAGE 4: Automated Communication
        if (mappedStatus === "shortlisted") {
          const { rows: appDetails } = await db.query(
            `SELECT c.email, c.first_name, j.title, co.name AS company_name, j.company_id
             FROM applications a
             JOIN candidates c ON c.id = a.candidate_id
             JOIN jobs j ON j.id = a.job_id
             JOIN companies co ON co.id = j.company_id
             WHERE a.id = $1`,
            [req.params.applicationId]
          );
          if (appDetails.length > 0) {
            const d = appDetails[0];
            await sendShortlistedEmail({
              to: d.email,
              candidateName: d.first_name,
              jobTitle: d.title,
              companyName: d.company_name,
              companyId: d.company_id,
              applicationId: req.params.applicationId,
            });
          }
        }
      }

      // When moved to interview or assessment stage, auto-create a pending interview record if none exists
      if (stageInfo[0]?.name === "interview" || stageInfo[0]?.name === "assessment") {
        const { rows: appDetail } = await db.query(
          `SELECT a.candidate_id, a.job_id, c.email AS candidate_email,
                  c.first_name || ' ' || c.last_name AS candidate_name,
                  j.title AS job_title, j.company_id
           FROM applications a
           JOIN candidates c ON c.id = a.candidate_id
           JOIN jobs j ON j.id = a.job_id
           WHERE a.id = $1`,
          [req.params.applicationId]
        );
        if (appDetail.length > 0) {
          const d = appDetail[0];
          // Determine stage type from job config
          const { rows: stageConfigs } = await db.query(
            `SELECT stage_type FROM interview_stage_configs
             WHERE job_id = $1 AND stage_name ILIKE $2 AND is_active = TRUE
             LIMIT 1`,
            [d.job_id, `%${stageInfo[0].name}%`]
          );
          const stageType = stageConfigs[0]?.stage_type || 'technical';

          await db.query(
            `INSERT INTO interviews
               (title, status, candidate_id, candidate_email, job_id, company_id,
                application_id, interview_type, created_by)
             SELECT $1::varchar, 'pending', $2, $3, $4, $5, $6::uuid, $7::varchar, $8
             WHERE NOT EXISTS (
               SELECT 1 FROM interviews
               WHERE application_id = $6::uuid AND status NOT IN ('cancelled', 'rejected')
                 AND (interview_type = $7::varchar OR title = $1::varchar)
             )`,
            [
              `${stageInfo[0].name.toUpperCase()}: ${d.job_title}`,
              d.candidate_id,
              d.candidate_email,
              d.job_id,
              d.company_id,
              req.params.applicationId,
              (stageType === 'ai_voice' || stageType === 'ai_interview') ? 'ai' : 'video',
              req.user!.userId,
            ]
          );
        }
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'pipeline_move', 'applications', $2, $3, $4)`,
        [
          req.user!.userId,
          req.params.applicationId,
          req.ip,
          JSON.stringify({ from: fromStageId, to: stageId }),
        ]
      );

      res.json({ message: "Candidate moved", applicationId: req.params.applicationId, stageId });
    } catch (err) {
      logger.error("Pipeline move error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /pipeline/:applicationId/history — stage change history ─────────
pipelineRouter.get(
  "/:applicationId/history",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT ph.id, ph.notes, ph.created_at,
                fs.display AS from_stage, ts.display AS to_stage,
                u.email AS changed_by_email
         FROM pipeline_history ph
         LEFT JOIN pipeline_stages fs ON fs.id = ph.from_stage_id
         JOIN pipeline_stages ts ON ts.id = ph.to_stage_id
         LEFT JOIN users u ON u.id = ph.changed_by
         WHERE ph.application_id = $1
         ORDER BY ph.created_at DESC`,
        [req.params.applicationId]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Pipeline history error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /pipeline/:applicationId/convert-to-ai ─────────
pipelineRouter.post(
  "/:applicationId/convert-to-ai",
  requirePermission("manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { applicationId } = req.params;

      // 1. Find the latest interview for this application
      const { rows: interviewRows } = await db.query(
        `SELECT id, interview_type FROM interviews 
         WHERE application_id = $1 
         ORDER BY created_at DESC LIMIT 1`,
        [applicationId]
      );

      if (interviewRows.length === 0) {
        // If no interview exists, we can't "convert" it, 
        // but we could potentially create one if they are in an interview stage.
        res.status(404).json({ error: "No interview found for this application to convert." });
        return;
      }

      const interviewId = interviewRows[0].id;

      // 2. Update to 'ai' type
      await db.query(
        `UPDATE interviews SET interview_type = 'ai', updated_at = NOW() WHERE id = $1`,
        [interviewId]
      );

      // 3. Optional: Add an audit log or notification
      logger.info(`Interview ${interviewId} converted to AI for application ${applicationId} by user ${req.user!.userId}`);

      res.json({ message: "Interview converted to AI successfully", interviewId });
    } catch (err) {
      logger.error("Convert to AI error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// RECRUITER OVERRIDES
// ─────────────────────────────────────────────────────────────────────────────

// ───────── POST /pipeline/:applicationId/override ─────────
pipelineRouter.post(
  "/:applicationId/override",
  requireAnyPermission("manage_pipeline", "edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { applicationId } = req.params;
      // Accept both snake_case and camelCase field names
      const override_decision = req.body.override_decision ?? req.body.overrideDecision;
      const notes            = req.body.notes;
      const override_score   = req.body.override_score   ?? req.body.overrideScore;
      const stage_config_id  = req.body.stage_config_id  ?? req.body.stageConfigId ?? null;

      if (!override_decision || !notes?.trim()) {
        res.status(400).json({ error: "override_decision and notes are required" });
        return;
      }
      const validDecisions = ["shortlist", "reject", "hold", "advance"];
      if (!validDecisions.includes(override_decision)) {
        res.status(400).json({ error: `override_decision must be one of: ${validDecisions.join(", ")}` });
        return;
      }

      const { rows: appRows } = await db.query(
        `SELECT a.id, a.candidate_id, a.job_id, j.company_id,
                cjs.overall_score AS ai_score, ais.recommendation AS ai_recommendation
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         LEFT JOIN candidate_job_scores cjs ON cjs.candidate_id = a.candidate_id AND cjs.job_id = a.job_id
         LEFT JOIN ai_interview_scores ais ON ais.interview_id IN (
           SELECT id FROM interviews WHERE application_id = a.id ORDER BY created_at DESC LIMIT 1
         )
         WHERE a.id = $1`,
        [applicationId]
      );
      if (appRows.length === 0) { res.status(404).json({ error: "Application not found" }); return; }
      if (!req.user!.roles.includes("admin") && req.user!.companyId &&
          appRows[0].company_id !== req.user!.companyId) {
        res.status(403).json({ error: "Cross-tenant access denied" }); return;
      }

      const app = appRows[0];
      const { rows } = await db.query(
        `INSERT INTO recruiter_score_overrides
           (application_id, stage_config_id, original_score, override_score,
            original_decision, override_decision, notes, overridden_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [applicationId, stage_config_id ?? null, app.ai_score ?? null,
         override_score ?? null, app.ai_recommendation ?? null,
         override_decision, notes.trim(), req.user!.userId]
      );

      // Push status change based on decision
      const decisionToStatus: Record<string, string> = {
        shortlist: "shortlisted", reject: "rejected",
        hold: "under_review", advance: "interview_scheduled",
      };
      const newStatus = decisionToStatus[override_decision];
      if (newStatus) {
        await db.query(
          `UPDATE applications SET status = $1::application_status,
           last_status_by = $2, last_status_note = $3, last_status_at = NOW(), updated_at = NOW()
           WHERE id = $4`,
          [newStatus, req.user!.userId, notes.trim(), applicationId]
        ).catch(() => {}); // state machine may block — override still recorded

        // STAGE 4: Automated Communication
        if (newStatus === "shortlisted") {
          const { rows: appDetails } = await db.query(
            `SELECT c.email, c.first_name, j.title, co.name AS company_name, j.company_id
             FROM applications a
             JOIN candidates c ON c.id = a.candidate_id
             JOIN jobs j ON j.id = a.job_id
             JOIN companies co ON co.id = j.company_id
             WHERE a.id = $1`,
            [applicationId]
          );
          if (appDetails.length > 0) {
            const d = appDetails[0];
            await sendShortlistedEmail({
              to: d.email,
              candidateName: d.first_name,
              jobTitle: d.title,
              companyName: d.company_name,
              companyId: d.company_id,
              applicationId: applicationId,
            });
          }
        }
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1,'score_override','applications',$2,$3,$4)`,
        [req.user!.userId, applicationId, req.ip,
         JSON.stringify({ override_decision, override_score, original_score: app.ai_score })]
      );

      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Override error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /pipeline/:applicationId/override ─────────
pipelineRouter.get(
  "/:applicationId/override",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT rso.*, u.email AS overridden_by_email, u.first_name, u.last_name
         FROM recruiter_score_overrides rso
         JOIN users u ON u.id = rso.overridden_by
         WHERE rso.application_id = $1
         ORDER BY rso.overridden_at DESC`,
        [req.params.applicationId]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get override error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// APPLICATION NOTES
// ─────────────────────────────────────────────────────────────────────────────

// ───────── GET /pipeline/:applicationId/notes ─────────
pipelineRouter.get(
  "/:applicationId/notes",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT an.*, u.email AS author_email, u.first_name, u.last_name, isc.stage_name
         FROM application_notes an
         JOIN users u ON u.id = an.created_by
         LEFT JOIN interview_stage_configs isc ON isc.id = an.stage_config_id
         WHERE an.application_id = $1
         ORDER BY an.created_at DESC`,
        [req.params.applicationId]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get notes error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /pipeline/:applicationId/notes ─────────
pipelineRouter.post(
  "/:applicationId/notes",
  requireAnyPermission("manage_pipeline", "edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { note, stage_config_id } = req.body;
      const is_private = req.body.is_private ?? req.body.isPrivate ?? true;
      if (!note?.trim()) { res.status(400).json({ error: "note is required" }); return; }
      const { rows } = await db.query(
        `INSERT INTO application_notes (application_id, stage_config_id, note, is_private, created_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.params.applicationId, stage_config_id ?? null,
         note.trim(), is_private, req.user!.userId]
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Post note error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// STAGE PROGRESS
// ─────────────────────────────────────────────────────────────────────────────

// ───────── GET /pipeline/:applicationId/stage-progress ─────────
pipelineRouter.get(
  "/:applicationId/stage-progress",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT asp.*, isc.stage_name, isc.stage_order, isc.stage_type,
                isc.pass_threshold, isc.weightage
         FROM application_stage_progress asp
         JOIN interview_stage_configs isc ON isc.id = asp.stage_config_id
         WHERE asp.application_id = $1
         ORDER BY isc.stage_order ASC, asp.attempt_number ASC`,
        [req.params.applicationId]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Stage progress error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// RESCHEDULE INTERVIEW
// ─────────────────────────────────────────────────────────────────────────────

// ───────── POST /pipeline/:applicationId/reschedule ─────────
pipelineRouter.post(
  "/:applicationId/reschedule",
  requireAnyPermission("manage_pipeline", "schedule_interview"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { applicationId } = req.params;
      const { reason, stage_config_id } = req.body;

      const { rows: inviteRows } = await db.query(
        `SELECT * FROM ai_interview_invitations
         WHERE application_id = $1 AND status NOT IN ('completed','expired')
         ORDER BY created_at DESC LIMIT 1`,
        [applicationId]
      );
      if (inviteRows.length === 0) {
        res.status(404).json({ error: "No active interview invitation found" }); return;
      }
      const invite = inviteRows[0];

      const { rows: countRows } = await db.query(
        `SELECT COUNT(*) AS cnt FROM ai_interview_invitations WHERE application_id = $1`,
        [applicationId]
      );
      const totalAttempts = parseInt(countRows[0].cnt);
      const maxAttempts = invite.max_attempts ?? 2;

      if (totalAttempts >= maxAttempts) {
        res.status(409).json({
          error: `Maximum reschedule limit reached (${maxAttempts}).`,
        }); return;
      }

      await db.query(
        "UPDATE ai_interview_invitations SET status = 'expired' WHERE id = $1",
        [invite.id]
      );

      const { randomBytes } = await import("crypto");
      const newToken = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

      const { rows: newInvite } = await db.query(
        `INSERT INTO ai_interview_invitations
           (application_id, candidate_id, job_id, invite_token, room_id, status,
            attempt_number, max_attempts, rescheduled_from, reschedule_reason,
            reschedule_count, stage_config_id, expires_at)
         VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [
          applicationId, invite.candidate_id, invite.job_id,
          newToken,
          `ai-${invite.candidate_id.slice(0, 8)}-${Date.now()}`,
          (invite.attempt_number ?? 1) + 1, maxAttempts,
          invite.id, reason ?? null,
          (invite.reschedule_count ?? 0) + 1,
          stage_config_id ?? invite.stage_config_id ?? null,
          expiresAt,
        ]
      );

      await db.query(
        `UPDATE applications SET status = 'interview_scheduled'::application_status,
         last_status_by = $1, last_status_note = $2, updated_at = NOW() WHERE id = $3`,
        [req.user!.userId, `Rescheduled: ${reason ?? "no reason given"}`, applicationId]
      ).catch(() => {});

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1,'interview_reschedule','applications',$2,$3,$4)`,
        [req.user!.userId, applicationId, req.ip,
         JSON.stringify({ old_invite: invite.id, new_invite: newInvite[0].id, reason })]
      );

      res.status(201).json({
        message: "Interview rescheduled",
        new_invite_id: newInvite[0].id,
        attempt_number: newInvite[0].attempt_number,
        attempts_remaining: maxAttempts - newInvite[0].attempt_number,
      });
    } catch (err) {
      logger.error("Reschedule error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /pipeline/transitions — state machine rulebook ─────────
pipelineRouter.get(
  "/transitions",
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  async (_req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT from_status, to_status, requires_role, requires_note, is_auto
         FROM application_status_transitions ORDER BY from_status, to_status`
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get transitions error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
