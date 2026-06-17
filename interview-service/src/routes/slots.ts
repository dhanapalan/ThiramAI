/**
 * Interview Slots Router — Phase 4: Candidate Scheduling System
 *
 * Recruiter endpoints (staff JWT required):
 *   POST   /slots              Create one or more available slots for a job
 *   GET    /slots              List slots for a job / interview
 *   DELETE /slots/:id          Cancel / remove a slot
 *   POST   /slots/invite       Create a scheduling invitation and send it to a candidate
 *
 * Candidate endpoints (invite token in Authorization header as Bearer):
 *   GET    /slots/available/:token   Get available slots for an invite
 *   POST   /slots/book               Book a slot (transactional, SELECT FOR UPDATE)
 *   POST   /slots/respond            Accept / reject invite (without picking a slot yet)
 */

import { Router, Request, Response } from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { db, redis } from "../index";
import { logger } from "../logger";

const router = Router();

const JWT_SECRET         = process.env.JWT_SECRET          || "changeme";
const CANDIDATE_APP_URL  = process.env.CANDIDATE_APP_URL   || "http://localhost:3000";
const INVITE_TTL_HOURS   = parseInt(process.env.INVITE_TTL_HOURS || "72", 10);

// ─── Token helpers ────────────────────────────────────────────────────────────

function issueInviteToken(candidateId: string, jobId: string, applicationId: string): string {
  return jwt.sign(
    { sub: candidateId, jobId, applicationId, type: "scheduling_invite" },
    JWT_SECRET,
    { expiresIn: `${INVITE_TTL_HOURS}h` },
  );
}

function verifyInviteToken(token: string): { candidateId: string; jobId: string; applicationId: string } | null {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    if (payload.type !== "scheduling_invite") return null;
    return {
      candidateId:   payload.sub as string,
      jobId:         payload.jobId,
      applicationId: payload.applicationId,
    };
  } catch {
    return null;
  }
}

// Middleware: extract candidate identity from scheduling invite token
function candidateFromToken(req: Request, res: Response, next: () => void) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : req.query.token as string;
  if (!token) {
    res.status(401).json({ error: "Scheduling invite token required" });
    return;
  }
  const payload = verifyInviteToken(token);
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired invite token" });
    return;
  }
  (req as any).scheduleCandidate = payload;
  (req as any).inviteToken = token;
  next();
}

// ─── Conflict detection ───────────────────────────────────────────────────────

async function hasInterviewerConflict(
  interviewerIds: string[],
  slotDate: string,
  startTime: string,
  endTime: string,
  excludeSlotId?: string,
): Promise<boolean> {
  if (!interviewerIds.length) return false;

  const excludeClause = excludeSlotId ? `AND s.id != '${excludeSlotId}'` : "";

  const { rows } = await db.query(
    `SELECT 1
       FROM interview_slots s
       WHERE s.status = 'booked'
         ${excludeClause}
         AND s.slot_date = $1::DATE
         AND s.start_time < $3::TIME
         AND s.end_time   > $2::TIME
         AND s.interviewer_ids && $4::uuid[]
       LIMIT 1`,
    [slotDate, startTime, endTime, interviewerIds],
  );

  return rows.length > 0;
}

// ─── ════════════════ RECRUITER ENDPOINTS ════════════════ ─────────────────────

// POST /slots — Create one or more available slots
router.post("/", async (req: Request, res: Response) => {
  const user = (req as any).user;
  const { jobId, slots } = req.body as {
    jobId: string;
    slots: Array<{
      slotDate:      string;   // "2025-06-15"
      startTime:     string;   // "09:00"
      endTime:       string;   // "09:45"
      timezone?:     string;
      durationMins?: number;
      interviewerIds?: string[];
      notes?: string;
    }>;
  };

  if (!jobId || !Array.isArray(slots) || slots.length === 0) {
    return res.status(400).json({ error: "jobId and non-empty slots array required" });
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    const created = [];
    for (const s of slots) {
      if (!s.slotDate || !s.startTime || !s.endTime) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Each slot needs slotDate, startTime, endTime" });
      }

      // Check interviewer conflicts
      if (s.interviewerIds?.length) {
        const conflict = await hasInterviewerConflict(
          s.interviewerIds, s.slotDate, s.startTime, s.endTime,
        );
        if (conflict) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: `Interviewer conflict on ${s.slotDate} ${s.startTime}–${s.endTime}`,
          });
        }
      }

      const { rows: [row] } = await client.query(
        `INSERT INTO interview_slots
             (company_id, job_id, slot_date, start_time, end_time, timezone,
              duration_mins, interviewer_ids, notes, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING *`,
        [
          user.companyId,
          jobId,
          s.slotDate,
          s.startTime,
          s.endTime,
          s.timezone || "UTC",
          s.durationMins || 30,
          s.interviewerIds || [],
          s.notes || null,
          user.userId,
        ],
      );
      created.push(row);
    }

    await client.query("COMMIT");
    res.status(201).json({ created, count: created.length });
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error("Create slots error", err);
    res.status(500).json({ error: "Failed to create slots" });
  } finally {
    client.release();
  }
});

// GET /slots — List slots for a job or interview
router.get("/", async (req: Request, res: Response) => {
  const user = (req as any).user;
  const { jobId, interviewId, status, from, to } = req.query as Record<string, string>;

  const conditions: string[] = ["s.company_id = $1"];
  const params: unknown[]   = [user.companyId];
  let idx = 2;

  if (jobId)       { conditions.push(`s.job_id = $${idx++}`);         params.push(jobId); }
  if (interviewId) { conditions.push(`s.interview_id = $${idx++}`);   params.push(interviewId); }
  if (status)      { conditions.push(`s.status = $${idx++}`);         params.push(status); }
  if (from)        { conditions.push(`s.slot_date >= $${idx++}::DATE`); params.push(from); }
  if (to)          { conditions.push(`s.slot_date <= $${idx++}::DATE`); params.push(to); }

  try {
    const { rows } = await db.query(
      `SELECT s.*,
              j.title AS job_title,
              c.first_name || ' ' || c.last_name AS booked_by_name,
              c.email AS booked_by_email
         FROM interview_slots s
         LEFT JOIN jobs j ON j.id = s.job_id
         LEFT JOIN candidates c ON c.id = s.booked_by
         WHERE ${conditions.join(" AND ")}
         ORDER BY s.slot_date ASC, s.start_time ASC`,
      params,
    );
    res.json(rows);
  } catch (err) {
    logger.error("List slots error", err);
    res.status(500).json({ error: "Failed to list slots" });
  }
});

// DELETE /slots/:id — Cancel / remove a slot
router.delete("/:id", async (req: Request, res: Response) => {
  const user = (req as any).user;
  const { id } = req.params;

  try {
    const { rows: [slot] } = await db.query(
      `UPDATE interview_slots
         SET status = 'cancelled', updated_at = NOW()
         WHERE id = $1 AND company_id = $2 AND status = 'available'
         RETURNING *`,
      [id, user.companyId],
    );

    if (!slot) {
      return res.status(404).json({ error: "Slot not found or already booked" });
    }
    res.json({ message: "Slot cancelled", slot });
  } catch (err) {
    logger.error("Cancel slot error", err);
    res.status(500).json({ error: "Failed to cancel slot" });
  }
});

// POST /slots/invite — Create scheduling invitation and send to candidate
router.post("/invite", async (req: Request, res: Response) => {
  const user = (req as any).user;
  const { candidateId, jobId, applicationId } = req.body as {
    candidateId: string; jobId: string; applicationId: string;
  };

  if (!candidateId || !jobId || !applicationId) {
    return res.status(400).json({ error: "candidateId, jobId, applicationId required" });
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Fetch context
    const { rows: [ctx] } = await client.query(
      `SELECT
          c.first_name || ' ' || c.last_name AS candidate_name,
          c.email AS candidate_email,
          j.title AS job_title,
          co.name AS company_name,
          co.id   AS company_id
        FROM candidates c
        JOIN jobs j       ON j.id = $2
        JOIN companies co ON co.id = j.company_id
        WHERE c.id = $1`,
      [candidateId, jobId],
    );
    if (!ctx) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Candidate or job not found" });
    }

    const token     = issueInviteToken(candidateId, jobId, applicationId);
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000);
    const inviteUrl = `${CANDIDATE_APP_URL}/interviews/schedule?token=${token}`;

    // Upsert scheduling invitation
    const { rows: [inv] } = await client.query(
      `INSERT INTO scheduling_invitations
           (candidate_id, job_id, application_id, company_id, invite_token,
            status, expires_at, email_sent_at)
         VALUES ($1,$2,$3,$4,$5,'slots_offered',$6,NOW())
         ON CONFLICT (candidate_id, job_id) DO UPDATE SET
           invite_token  = EXCLUDED.invite_token,
           status        = 'slots_offered',
           expires_at    = EXCLUDED.expires_at,
           email_sent_at = NOW(),
           updated_at    = NOW()
         RETURNING *`,
      [candidateId, jobId, applicationId, ctx.company_id, token, expiresAt],
    );

    await client.query("COMMIT");

    // Publish Redis event so notification-service sends the scheduling email
    await redis.publish("candidate.schedule_invite", JSON.stringify({
      candidateId,
      jobId,
      inviteToken:    token,
      inviteUrl,
      candidateName:  ctx.candidate_name,
      candidateEmail: ctx.candidate_email,
      jobTitle:       ctx.job_title,
      companyName:    ctx.company_name,
      expiresAt:      expiresAt.toISOString(),
    }));

    res.status(201).json({
      invitationId: inv.id,
      inviteUrl,
      expiresAt,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error("Create scheduling invite error", err);
    res.status(500).json({ error: "Failed to create scheduling invitation" });
  } finally {
    client.release();
  }
});

// ─── ════════════════ CANDIDATE ENDPOINTS ════════════════ ──────────────────────

// GET /slots/available/:token — Candidate sees available slots for their invite
router.get("/available/:token", candidateFromToken, async (req: Request, res: Response) => {
  const { candidateId, jobId } = (req as any).scheduleCandidate;

  try {
    // Verify invitation is still active
    const { rows: [inv] } = await db.query(
      `SELECT si.*, co.name AS company_name, j.title AS job_title
         FROM scheduling_invitations si
         JOIN jobs j       ON j.id = si.job_id
         JOIN companies co ON co.id = si.company_id
         WHERE si.candidate_id = $1
           AND si.job_id = $2
           AND si.status IN ('slots_offered', 'pending')
           AND si.expires_at > NOW()`,
      [candidateId, jobId],
    );
    if (!inv) {
      return res.status(404).json({ error: "Invitation not found or expired" });
    }

    // Load available slots
    const { rows: slots } = await db.query(
      `SELECT
          s.id,
          s.slot_date,
          s.start_time,
          s.end_time,
          s.timezone,
          s.duration_mins,
          s.notes,
          EXTRACT(DOW FROM s.slot_date) AS day_of_week
        FROM interview_slots s
        WHERE s.job_id = $1
          AND s.status = 'available'
          AND s.slot_date >= CURRENT_DATE
        ORDER BY s.slot_date ASC, s.start_time ASC`,
      [jobId],
    );

    // Group by date for the UI
    const byDate: Record<string, typeof slots> = {};
    for (const s of slots) {
      const d = s.slot_date instanceof Date
        ? s.slot_date.toISOString().slice(0, 10)
        : String(s.slot_date);
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(s);
    }

    res.json({
      invitation: {
        id:          inv.id,
        status:      inv.status,
        jobTitle:    inv.job_title,
        companyName: inv.company_name,
        expiresAt:   inv.expires_at,
      },
      slotsByDate: byDate,
      totalSlots:  slots.length,
    });
  } catch (err) {
    logger.error("Get available slots error", err);
    res.status(500).json({ error: "Failed to get available slots" });
  }
});

// POST /slots/book — Candidate books a slot (transactional lock)
router.post("/book", candidateFromToken, async (req: Request, res: Response) => {
  const { candidateId, jobId, applicationId } = (req as any).scheduleCandidate;
  const { slotId } = req.body as { slotId: string };

  if (!slotId) {
    return res.status(400).json({ error: "slotId required" });
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // ── Step 1: Lock the slot row (SELECT FOR UPDATE prevents concurrent booking)
    const { rows: [slot] } = await client.query(
      `SELECT * FROM interview_slots
         WHERE id = $1
           AND status = 'available'
           AND slot_date >= CURRENT_DATE
         FOR UPDATE`,
      [slotId],
    );

    if (!slot) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "Slot is no longer available — it may have been booked by another candidate.",
      });
    }

    // ── Step 2: Verify the slot belongs to the candidate's job
    if (slot.job_id !== jobId) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Slot does not match your interview invitation" });
    }

    // ── Step 3: Conflict check — candidate can't double-book for same job
    const { rows: existingBooking } = await client.query(
      `SELECT 1 FROM interview_slots
         WHERE booked_by = $1 AND job_id = $2 AND status = 'booked'
         LIMIT 1`,
      [candidateId, jobId],
    );
    if (existingBooking.length > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "You have already booked a slot for this position." });
    }

    // ── Step 4: Interviewer conflict check
    if (slot.interviewer_ids?.length) {
      const conflict = await hasInterviewerConflict(
        slot.interviewer_ids,
        slot.slot_date instanceof Date ? slot.slot_date.toISOString().slice(0, 10) : slot.slot_date,
        slot.start_time,
        slot.end_time,
        slotId,
      );
      if (conflict) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "An interviewer is no longer available for this slot." });
      }
    }

    // ── Step 5: Create the interview record
    const scheduledAt = `${slot.slot_date instanceof Date ? slot.slot_date.toISOString().slice(0, 10) : slot.slot_date}T${slot.start_time}`;

    const { rows: [cand] } = await client.query(
      `SELECT c.email, c.first_name || ' ' || c.last_name AS name,
              j.title AS job_title, j.id AS job_id, j.company_id,
              co.name AS company_name
         FROM candidates c
         JOIN jobs j ON j.id = $2
         JOIN companies co ON co.id = j.company_id
         WHERE c.id = $1`,
      [candidateId, jobId],
    );

    // If this slot was pre-linked to an interview (e.g. an AI Voice interview
    // created by the recruiter ahead of time), inherit its interview_type
    // instead of always defaulting to 'video'.
    let interviewType = "video";
    if (slot.interview_id) {
      const { rows: [linked] } = await client.query(
        `SELECT interview_type FROM interviews WHERE id = $1`,
        [slot.interview_id],
      );
      if (linked?.interview_type) interviewType = linked.interview_type;
    }

    const { rows: [interview] } = await client.query(
      `INSERT INTO interviews
           (title, status, candidate_id, candidate_email, job_id, company_id,
            scheduled_at, duration, interview_type, created_by)
         VALUES ($1,'scheduled',$2,$3,$4,$5,$6,$7,$8, NULL)
         RETURNING *`,
      [
        `${cand.job_title} — ${cand.name}`,
        candidateId,
        cand.email,
        jobId,
        cand.company_id,
        scheduledAt,
        slot.duration_mins,
        interviewType,
      ],
    );

    // Add interviewers to panel
    for (const uid of (slot.interviewer_ids || [])) {
      await client.query(
        `INSERT INTO interview_panels (interview_id, interviewer_id, role)
           VALUES ($1, $2, 'interviewer') ON CONFLICT DO NOTHING`,
        [interview.id, uid],
      );
    }

    // Create video session (room)
    const roomId = `room-${crypto.randomUUID().slice(0, 12)}`;
    await client.query(
      `INSERT INTO interview_sessions (interview_id, room_id, status)
         VALUES ($1, $2, 'scheduled')`,
      [interview.id, roomId],
    );

    // ── Step 6: Mark slot as booked
    await client.query(
      `UPDATE interview_slots
         SET status = 'booked',
             booked_by = $1,
             booked_at = NOW(),
             resulting_interview_id = $2,
             updated_at = NOW()
         WHERE id = $3`,
      [candidateId, interview.id, slotId],
    );

    // ── Step 7: Update scheduling invitation
    await client.query(
      `UPDATE scheduling_invitations
         SET status = 'booked',
             booked_slot_id = $1,
             responded_at = NOW(),
             updated_at = NOW()
         WHERE candidate_id = $2 AND job_id = $3`,
      [slotId, candidateId, jobId],
    );

    await client.query("COMMIT");

    // Publish event for notifications
    await redis.publish("interview:scheduled", JSON.stringify({
      interviewId:   interview.id,
      jobId,
      candidateId,
      scheduledAt,
      panelMembers:  (slot.interviewer_ids || []).map((id: string) => ({ userId: id })),
      roomId,
      createdBy:     null,
    }));

    logger.info(`Slot ${slotId} booked by candidate ${candidateId} → interview ${interview.id}`);

    res.status(201).json({
      message:     "Slot booked successfully",
      interviewId: interview.id,
      roomId,
      scheduledAt,
      durationMins: slot.duration_mins,
      slot: {
        id:        slotId,
        date:      slot.slot_date,
        startTime: slot.start_time,
        endTime:   slot.end_time,
        timezone:  slot.timezone,
      },
    });
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error("Book slot error", err);
    res.status(500).json({ error: "Failed to book slot" });
  } finally {
    client.release();
  }
});

// POST /slots/respond — Accept / Reject invite (without picking a slot yet)
router.post("/respond", candidateFromToken, async (req: Request, res: Response) => {
  const { candidateId, jobId } = (req as any).scheduleCandidate;
  const { action, rejectReason } = req.body as {
    action: "accept" | "reject";
    rejectReason?: string;
  };

  if (action !== "accept" && action !== "reject") {
    return res.status(400).json({ error: "action must be 'accept' or 'reject'" });
  }

  try {
    const newStatus = action === "reject" ? "rejected" : "slots_offered";

    const { rows: [inv] } = await db.query(
      `UPDATE scheduling_invitations
         SET status = $1,
             reject_reason = $2,
             responded_at = NOW(),
             updated_at = NOW()
         WHERE candidate_id = $3 AND job_id = $4
           AND status IN ('pending', 'slots_offered')
           AND expires_at > NOW()
         RETURNING *`,
      [newStatus, rejectReason || null, candidateId, jobId],
    );

    if (!inv) {
      return res.status(404).json({ error: "Invitation not found, expired, or already responded" });
    }

    if (action === "reject") {
      await redis.publish("scheduling_invitation.rejected", JSON.stringify({
        candidateId, jobId, reason: rejectReason,
      }));
    }

    res.json({ status: inv.status, message: action === "reject" ? "Invitation declined" : "Invitation accepted — please pick a slot" });
  } catch (err) {
    logger.error("Respond to invite error", err);
    res.status(500).json({ error: "Failed to process response" });
  }
});

export { router as slotsRouter };
