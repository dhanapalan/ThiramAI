/**
 * Workflow Engine — Step 3.1
 *
 * Triggered by the Redis event `candidate.scored` (published by ai-services
 * after every scoring run).
 *
 * When shortlisted = true, the engine executes these steps in order:
 *
 *  1. Move the candidate's pipeline stage to "screening"
 *  2. Update application status to "screening"
 *  3. Create/upsert an AI interview invitation record
 *  4. Generate a Claude-powered invite email and send it
 *  5. Save in-app notification for the candidate
 *  6. Push real-time event to candidate (Pusher) + recruiter (Pusher)
 *  7. Log every action to workflow_logs
 *
 * When shortlisted = false (auto-reject path) and score ≤ reject_threshold:
 *  1. Log the decision (no automatic rejection email — left to recruiter)
 *  2. Push score-updated event to recruiter channel
 */

import crypto from "crypto";
import jwt from "jsonwebtoken";
import { Pool } from "pg";
import { logger } from "./logger";
import { sendEmail } from "./email";
import { generateInviteEmail, InviteContext } from "./claude-email";
import {
  pushShortlisted,
  pushInterviewInvited,
  pushPipelineMoved,
  pushScoreUpdated,
  companyChannel,
  candidateChannel,
} from "./realtime";

// ─── Env ─────────────────────────────────────────────────────────────────────

const CANDIDATE_APP_URL = process.env.CANDIDATE_APP_URL   || "http://localhost:3000";
const JWT_SECRET        = process.env.JWT_SECRET           || "changeme";
const INVITE_TTL_HOURS  = parseInt(process.env.INVITE_TTL_HOURS || "72", 10);
const AI_INTERVIEW_MINS = parseInt(process.env.AI_INTERVIEW_MINS || "30", 10);

// ─── Redis event payload ──────────────────────────────────────────────────────

export interface CandidateScoredEvent {
  candidateId:      string;
  jobId:            string;
  overallScore:     number;
  shortlisted:      boolean;
  shortlistReason?: string;
  strengths?:       string;
  recommendation?:  string;
  isManual?:        boolean;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateInviteToken(candidateId: string, jobId: string): string {
  return jwt.sign(
    { sub: candidateId, jobId, type: "ai_interview_invite" },
    JWT_SECRET,
    { expiresIn: `${INVITE_TTL_HOURS}h` },
  );
}

function buildRoomUrl(token: string): string {
  return `${CANDIDATE_APP_URL}/interviews/ai-start?token=${token}`;
}

async function logAction(
  db: Pool,
  opts: {
    triggerEvent: string;
    entityType:   string;
    entityId:     string;
    action:       string;
    status:       "success" | "failed" | "skipped";
    payload?:     object;
    error?:       string;
  },
) {
  try {
    await db.query(
      `INSERT INTO workflow_logs
           (trigger_event, entity_type, entity_id, action, status, payload, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        opts.triggerEvent,
        opts.entityType,
        opts.entityId,
        opts.action,
        opts.status,
        JSON.stringify(opts.payload ?? {}),
        opts.error ?? null,
      ],
    );
  } catch (err) {
    logger.error("workflow_logs insert failed", err);
  }
}

// ─── DB fetchers ──────────────────────────────────────────────────────────────

interface FullContext {
  candidateName:  string;
  candidateEmail: string;
  candidateId:    string;
  jobTitle:       string;
  companyName:    string;
  companyId:      string;
  applicationId:  string;
  screeningStageId: string | null;
  pendingApprovalStageId: string | null;
}

async function fetchContext(db: Pool, candidateId: string, jobId: string): Promise<FullContext | null> {
  const { rows } = await db.query(
    `SELECT
        c.first_name || ' ' || c.last_name  AS candidate_name,
        c.email                             AS candidate_email,
        c.id                                AS candidate_id,
        j.title                             AS job_title,
        co.name                             AS company_name,
        co.id                               AS company_id,
        a.id                                AS application_id,
        ps_s.id                             AS screening_stage_id,
        ps_p.id                             AS pending_approval_stage_id
      FROM candidates c
      JOIN applications a  ON a.candidate_id = c.id AND a.job_id = $2
      JOIN jobs j          ON j.id = $2
      JOIN companies co    ON co.id = j.company_id
      LEFT JOIN pipeline_stages ps_s
        ON ps_s.company_id = co.id AND LOWER(ps_s.name) = 'screening'
      LEFT JOIN pipeline_stages ps_p
        ON ps_p.company_id = co.id AND LOWER(ps_p.name) = 'pending_approval'
      WHERE c.id = $1
      LIMIT 1`,
    [candidateId, jobId],
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    candidateName:    r.candidate_name,
    candidateEmail:   r.candidate_email,
    candidateId:      r.candidate_id,
    jobTitle:         r.job_title,
    companyName:      r.company_name,
    companyId:        r.company_id,
    applicationId:    r.application_id,
    screeningStageId: r.screening_stage_id,
    pendingApprovalStageId: r.pending_approval_stage_id,
  };
}

// ─── Step 1 + 2: Move pipeline + update application status ───────────────────

async function movePipelineToScreening(
  db: Pool,
  ctx: FullContext,
  adminId?: string,
): Promise<void> {
  if (!ctx.screeningStageId) {
    await logAction(db, {
      triggerEvent: "candidate.approved",
      entityType: "application",
      entityId: ctx.applicationId,
      action: "move_pipeline_stage",
      status: "skipped",
      payload: { reason: "screening stage not found for company" },
    });
    return;
  }

  // Fetch current stage
  const { rows: [current] } = await db.query(
    `SELECT cp.stage_id, ps.name AS stage_name
       FROM candidate_pipeline cp
       JOIN pipeline_stages ps ON ps.id = cp.stage_id
       WHERE cp.application_id = $1`,
    [ctx.applicationId],
  );

  const fromStageId   = current?.stage_id   ?? null;
  const fromStageName = current?.stage_name  ?? "unknown";

  // Upsert candidate_pipeline
  await db.query(
    `INSERT INTO candidate_pipeline (application_id, stage_id, entered_at, updated_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (application_id) DO UPDATE SET
         stage_id   = EXCLUDED.stage_id,
         updated_at = NOW()`,
    [ctx.applicationId, ctx.screeningStageId],
  );

  // Record history
  await db.query(
    `INSERT INTO pipeline_history (application_id, from_stage_id, to_stage_id, changed_by, notes)
       VALUES ($1, $2, $3, $4, $5)`,
    [
      ctx.applicationId,
      fromStageId,
      ctx.screeningStageId,
      adminId || null,
      adminId ? `Approved by HR for AI interview` : `Moved to Screening`,
    ],
  );

  // Update application status
  await db.query(
    `UPDATE applications SET status = 'screening', updated_at = NOW() WHERE id = $1`,
    [ctx.applicationId],
  );

  // Push to recruiter channel
  await pushPipelineMoved(ctx.companyId, {
    candidateName: ctx.candidateName,
    jobTitle:      ctx.jobTitle,
    fromStage:     fromStageName,
    toStage:       "Screening",
    applicationId: ctx.applicationId,
  }, db);

  await logAction(db, {
    triggerEvent: "candidate.approved",
    entityType: "application",
    entityId: ctx.applicationId,
    action: "move_pipeline_stage",
    status: "success",
    payload: { fromStage: fromStageName, toStage: "Screening" },
  });
}

async function movePipelineToPendingApproval(
  db: Pool,
  ctx: FullContext,
  event: CandidateScoredEvent,
): Promise<void> {
  const stageId = ctx.pendingApprovalStageId || ctx.screeningStageId; // fallback to screening if pending not defined
  if (!stageId) {
    await logAction(db, {
      triggerEvent: "candidate.scored",
      entityType: "application",
      entityId: ctx.applicationId,
      action: "move_pipeline_stage",
      status: "skipped",
      payload: { reason: "no target stage found for company" },
    });
    return;
  }

  // Fetch current stage for history record
  const { rows: [current] } = await db.query(
    `SELECT cp.stage_id, ps.name AS stage_name
       FROM candidate_pipeline cp
       JOIN pipeline_stages ps ON ps.id = cp.stage_id
       WHERE cp.application_id = $1`,
    [ctx.applicationId],
  );

  const fromStageId   = current?.stage_id   ?? null;
  const fromStageName = current?.stage_name  ?? "unknown";
  const toStageName   = ctx.pendingApprovalStageId ? "Pending Approval" : "Screening";

  // Upsert candidate_pipeline
  await db.query(
    `INSERT INTO candidate_pipeline (application_id, stage_id, entered_at, updated_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (application_id) DO UPDATE SET
         stage_id   = EXCLUDED.stage_id,
         updated_at = NOW()`,
    [ctx.applicationId, stageId],
  );

  // Record history
  await db.query(
    `INSERT INTO pipeline_history (application_id, from_stage_id, to_stage_id, changed_by, notes)
       VALUES ($1, $2, $3, NULL, $4)`,
    [
      ctx.applicationId,
      fromStageId,
      stageId,
      event.isManual
        ? `Shortlisted to ${toStageName} by recruiter override`
        : `Auto-shortlisted to ${toStageName} (score: ${event.overallScore.toFixed(1)})`,
    ],
  );

  // Update application status
  const appStatus = ctx.pendingApprovalStageId ? "reviewing" : "screening";
  await db.query(
    `UPDATE applications SET status = $1, updated_at = NOW() WHERE id = $2`,
    [appStatus, ctx.applicationId],
  );

  // Push to recruiter channel
  await pushPipelineMoved(ctx.companyId, {
    candidateName: ctx.candidateName,
    jobTitle:      ctx.jobTitle,
    fromStage:     fromStageName,
    toStage:       toStageName,
    applicationId: ctx.applicationId,
  }, db);

  await logAction(db, {
    triggerEvent: "candidate.scored",
    entityType: "application",
    entityId: ctx.applicationId,
    action: "move_pipeline_stage",
    status: "success",
    payload: { fromStage: fromStageName, toStage: toStageName, score: event.overallScore },
  });
}

// ─── Step 3: Create AI interview invitation ───────────────────────────────────

async function createInvitation(
  db: Pool,
  ctx: FullContext,
): Promise<{ token: string; roomUrl: string; expiresAt: Date } | null> {
  const token     = generateInviteToken(ctx.candidateId, ctx.jobTitle);
  const roomId    = `ai-${ctx.candidateId.slice(0, 8)}-${Date.now()}`;
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000);
  const roomUrl   = buildRoomUrl(token);

  try {
    await db.query(
      `INSERT INTO ai_interview_invitations
           (candidate_id, job_id, application_id, room_id, status,
            invite_token, expires_at)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)
         ON CONFLICT (candidate_id, job_id) DO UPDATE SET
           room_id      = EXCLUDED.room_id,
           invite_token = EXCLUDED.invite_token,
           status       = 'pending',
           expires_at   = EXCLUDED.expires_at,
           email_sent_at = NULL`,
      [ctx.candidateId, ctx.jobTitle, ctx.applicationId, roomId, token, expiresAt],
    );
    return { token, roomUrl, expiresAt };
  } catch (err) {
    logger.error("Failed to create AI interview invitation", err);
    return null;
  }
}

// ─── Step 4: Send Claude-generated invite email ───────────────────────────────

async function sendInviteEmail(
  db: Pool,
  ctx: FullContext,
  invite: { roomUrl: string; expiresAt: Date },
  event: CandidateScoredEvent,
): Promise<void> {
  const inviteCtx: InviteContext = {
    candidateName: ctx.candidateName,
    jobTitle:      ctx.jobTitle,
    companyName:   ctx.companyName,
    overallScore:  event.overallScore,
    strengths:     event.strengths || "strong technical profile",
    companyId:     ctx.companyId,
    interviewType: "ai_voice",
    roomUrl:       invite.roomUrl,
    expiresAt:     invite.expiresAt.toISOString(),
    durationMins:  AI_INTERVIEW_MINS,
  };

  const email = await generateInviteEmail(inviteCtx, db);

  await sendEmail({
    to:      ctx.candidateEmail,
    subject: email.subject,
    html:    email.html,
  });

  // Archive email body in the invitation record
  await db.query(
    `UPDATE ai_interview_invitations
       SET email_sent_at = NOW(), status = 'sent', email_content = $1
       WHERE candidate_id = $2 AND job_id = $3`,
    [email.html, ctx.candidateId, ctx.jobTitle],
  );

  await logAction(db, {
    triggerEvent: "candidate.scored",
    entityType: "candidate",
    entityId: ctx.candidateId,
    action: "send_invite_email",
    status: "success",
    payload: { to: ctx.candidateEmail, subject: email.subject },
  });
}

// ─── Step 5: In-app notification (candidate) ──────────────────────────────────

async function createCandidateNotification(
  db: Pool,
  ctx: FullContext,
  inviteUrl: string,
): Promise<void> {
  await db.query(
    `INSERT INTO notifications
       (candidate_id, type, title, message, link)
     VALUES ($1, 'success', $2, $3, $4)`,
    [
      ctx.candidateId,
      `You've been shortlisted for ${ctx.jobTitle}!`,
      `${ctx.companyName} has shortlisted you. Your AI interview invitation has been sent to ${ctx.candidateEmail}.`,
      inviteUrl,
    ],
  );
}

// ─── Step 6: In-app notification (recruiter) ─────────────────────────────────

async function createRecruiterNotifications(
  db: Pool,
  ctx: FullContext,
  score: number,
): Promise<void> {
  // Notify all recruiters / hiring managers for this company
  const { rows: recruiters } = await db.query(
    `SELECT u.id FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.company_id = $1
         AND r.name IN ('recruiter', 'hiring_manager', 'admin')`,
    [ctx.companyId],
  );

  for (const rec of recruiters) {
    await db.query(
      `INSERT INTO notifications
         (user_id, type, title, message, link)
       VALUES ($1, 'info', $2, $3, $4)`,
      [
        rec.id,
        `Candidate shortlisted — ${ctx.jobTitle}`,
        `${ctx.candidateName} scored ${score.toFixed(1)}/100 and has been moved to Screening. AI interview invite sent.`,
        `/recruiter/candidates/${ctx.candidateId}`,
      ],
    );
  }
}

// ─── Main workflow handler ────────────────────────────────────────────────────

export async function handleCandidateScored(
  event: CandidateScoredEvent,
  db: Pool,
): Promise<void> {
  const { candidateId, jobId, overallScore, shortlisted } = event;
  logger.info(`Workflow triggered: candidate ${candidateId}, job ${jobId}, score ${overallScore}, shortlisted: ${shortlisted}`);

  // Fetch full context
  const ctx = await fetchContext(db, candidateId, jobId);
  if (!ctx) {
    logger.warn(`Workflow: context not found for candidate ${candidateId}, job ${jobId}`);
    return;
  }

  // ── Always: push score-updated to recruiter channel ────────────────────────
  await pushScoreUpdated(ctx.companyId, {
    candidateName: ctx.candidateName,
    jobTitle:      ctx.jobTitle,
    score:         overallScore,
    shortlisted,
    applicationId: ctx.applicationId,
  }, db);

  if (!shortlisted) {
    await logAction(db, {
      triggerEvent: "candidate.scored",
      entityType: "application",
      entityId: ctx.applicationId,
      action: "shortlist_check",
      status: "skipped",
      payload: { score: overallScore, reason: "below threshold" },
    });
    return;
  }

  // ── Step 1 + 2: Move pipeline to Pending Approval ─────────────────────────
  await movePipelineToPendingApproval(db, ctx, event);

  // If we are using the new HR Approval flow, we STOP here.
  // The invitation will be created and sent ONLY after HR approves.
  if (ctx.pendingApprovalStageId) {
    logger.info(`Candidate ${candidateId} moved to Pending Approval. Waiting for HR.`);
    return;
  }

  // ── LEGACY FLOW (ONLY IF PENDING_APPROVAL STAGE IS MISSING) ────────────────
  // This ensures backward compatibility if the company hasn't set up the stage yet.

  // ── Step 3: AI invitation record ────────────────────────────────────────────
  const invite = await createInvitation(db, ctx);
  if (!invite) return;

  // ── Step 4: Claude invite email ─────────────────────────────────────────────
  try {
    await sendInviteEmail(db, ctx, invite, event);
  } catch (err) {
    logger.error("Invite email failed", err);
    await logAction(db, {
      triggerEvent: "candidate.scored",
      entityType: "candidate",
      entityId: candidateId,
      action: "send_invite_email",
      status: "failed",
      error: String(err),
    });
  }

  // ── Step 5: In-app notification (candidate) ─────────────────────────────────
  await createCandidateNotification(db, ctx, invite.roomUrl);

  // ── Step 6: In-app notification (recruiter) ─────────────────────────────────
  if (!event.isManual) {
    await createRecruiterNotifications(db, ctx, overallScore);
  }

  // ── Step 6b: Pusher push (candidate) ────────────────────────────────────────
  await pushShortlisted(candidateId, {
    jobTitle:    ctx.jobTitle,
    companyName: ctx.companyName,
    score:       overallScore,
    inviteUrl:   invite.roomUrl,
  }, db);

  await pushInterviewInvited(candidateId, {
    jobTitle:    ctx.jobTitle,
    companyName: ctx.companyName,
    roomUrl:     invite.roomUrl,
    expiresAt:   invite.expiresAt.toISOString(),
  }, db);

  logger.info(`Workflow complete for candidate ${candidateId}: pipeline moved, email sent, push delivered`);
}

/**
 * Triggered by HR approval of a candidate.
 * Moves them to Screening and sends the invite.
 */
export async function handleCandidateApproved(
  data: { applicationId: string; adminId: string },
  db: Pool,
): Promise<void> {
  const { applicationId, adminId } = data;
  logger.info(`Handling candidate approval for application ${applicationId} by ${adminId}`);

  // Fetch context using candidateId and jobId (need to get them from application first)
  const { rows: [app] } = await db.query(
    `SELECT candidate_id, job_id FROM applications WHERE id = $1`,
    [applicationId]
  );
  if (!app) {
    logger.warn(`Approval: application ${applicationId} not found`);
    return;
  }

  const ctx = await fetchContext(db, app.candidate_id, app.job_id);
  if (!ctx) return;

  // 1. Move to Screening
  await movePipelineToScreening(db, ctx, adminId);

  // 2. Create/Upsert Invitation
  const invite = await createInvitation(db, ctx);
  if (!invite) return;

  // 3. Send Email
  try {
    await sendInviteEmail(db, ctx, invite, { 
      overallScore: 0, // Not strictly needed for the template if it was already scored
      candidateId: ctx.candidateId,
      jobId: app.job_id,
      shortlisted: true 
    } as any);
  } catch (err) {
    logger.error("Approved invite email failed", err);
  }

  // 4. Notifications
  await createCandidateNotification(db, ctx, invite.roomUrl);

  // 5. Pusher
  await pushInterviewInvited(ctx.candidateId, {
    jobTitle:    ctx.jobTitle,
    companyName: ctx.companyName,
    roomUrl:     invite.roomUrl,
    expiresAt:   invite.expiresAt.toISOString(),
  }, db);
}
