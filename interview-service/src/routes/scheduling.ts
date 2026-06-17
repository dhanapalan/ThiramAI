import { Router, Request, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";
import { v4 as uuidv4 } from "uuid";

const router = Router();

// ─── List interviews (with filters) ───
router.get("/", async (req: Request, res: Response) => {
  try {
    const { status, job_id, candidate_id, from, to, page = "1", limit = "20" } = req.query;
    const user = (req as any).user;
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    // Company scoping for non-admins
    if (user?.companyId) {
      conditions.push(`i.company_id = $${idx++}`);
      params.push(user.companyId);
    }

    if (status) { conditions.push(`i.status = $${idx++}`); params.push(status); }
    if (job_id) { conditions.push(`i.job_id = $${idx++}`); params.push(job_id); }
    if (candidate_id) { conditions.push(`i.candidate_id = $${idx++}`); params.push(candidate_id); }
    if (from) { conditions.push(`i.scheduled_at >= $${idx++}`); params.push(from); }
    if (to) { conditions.push(`i.scheduled_at <= $${idx++}`); params.push(to); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const offset = (Math.max(1, parseInt(page as string, 10)) - 1) * parseInt(limit as string, 10);

    const { rows } = await db.query(`
      SELECT i.*,
        c.first_name || ' ' || c.last_name AS "candidateName",
        c.email AS "candidateEmail",
        j.title AS "jobTitle",
        u.first_name || ' ' || u.last_name AS "createdByName",
        (SELECT json_agg(json_build_object(
          'id', ip.id, 'interviewerId', ip.interviewer_id,
          'name', iu.first_name || ' ' || iu.last_name,
          'email', iu.email, 'role', ip.role, 'isLead', ip.is_lead
        )) FROM interview_panels ip
        JOIN users iu ON iu.id = ip.interviewer_id
        WHERE ip.interview_id = i.id) AS panel
      FROM interviews i
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      LEFT JOIN users u ON u.id = i.created_by
      ${where}
      ORDER BY i.scheduled_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
    `, [...params, parseInt(limit as string, 10), offset]);

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) FROM interviews i ${where}`, params
    );

    res.json({
      interviews: rows,
      total: parseInt(countRows[0].count, 10),
      page: parseInt(page as string, 10),
      limit: parseInt(limit as string, 10),
    });
  } catch (err) {
    logger.error("List interviews error", err);
    res.status(500).json({ error: "Failed to list interviews" });
  }
});

// ─── My interviews (for panel members / engineers) ───
router.get("/my", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.userId) return res.status(401).json({ error: "Unauthorized" });

    const { rows } = await db.query(`
      SELECT i.id, i.title, i.status, i.scheduled_at AS "scheduledAt",
        i.duration, i.interview_type AS type,
        c.first_name || ' ' || c.last_name AS "candidateName",
        j.title AS "jobTitle",
        s.room_id AS "sessionLink"
      FROM interview_panels ip
      JOIN interviews i ON i.id = ip.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      LEFT JOIN interview_sessions s ON s.interview_id = i.id
      WHERE ip.interviewer_id = $1
      ORDER BY i.scheduled_at DESC
    `, [user.userId]);

    res.json(rows);
  } catch (err) {
    logger.error("My interviews error", err);
    res.status(500).json({ error: "Failed to fetch interviews" });
  }
});

// ─── Assigned interviews (for external interviewers) ───
router.get("/assigned", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.userId) return res.status(401).json({ error: "Unauthorized" });

    const { rows } = await db.query(`
      SELECT i.id, i.title, i.status, i.scheduled_at AS "scheduledAt",
        i.interview_type AS type, i.duration,
        c.first_name || ' ' || c.last_name AS "candidateName",
        j.title AS "jobTitle",
        co.name AS company,
        s.room_id AS "sessionLink"
      FROM interview_panels ip
      JOIN interviews i ON i.id = ip.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      LEFT JOIN companies co ON co.id = j.company_id
      LEFT JOIN interview_sessions s ON s.interview_id = i.id
      WHERE ip.interviewer_id = $1
      ORDER BY i.scheduled_at DESC
    `, [user.userId]);

    res.json(rows);
  } catch (err) {
    logger.error("Assigned interviews error", err);
    res.status(500).json({ error: "Failed to fetch assigned interviews" });
  }
});

// ─── Get single interview ───
router.get("/:id", async (req: Request, res: Response) => {
  try {
    const { rows } = await db.query(`
      SELECT i.*,
        c.first_name || ' ' || c.last_name AS "candidateName",
        c.email AS "candidateEmail",
        j.title AS "jobTitle",
        s.room_id AS "roomId", s.status AS "sessionStatus",
        (SELECT json_agg(json_build_object(
          'id', ip.id, 'interviewerId', ip.interviewer_id,
          'name', iu.first_name || ' ' || iu.last_name,
          'email', iu.email, 'role', ip.role, 'isLead', ip.is_lead
        )) FROM interview_panels ip
        JOIN users iu ON iu.id = ip.interviewer_id
        WHERE ip.interview_id = i.id) AS panel,
        (SELECT json_agg(json_build_object(
          'id', f.id, 'interviewerId', f.interviewer_id,
          'name', fu.first_name || ' ' || fu.last_name,
          'technicalScore', f.technical_score,
          'communicationScore', f.communication_score,
          'problemSolvingScore', f.problem_solving_score,
          'recommendation', f.recommendation,
          'comments', f.comments, 'submittedAt', f.submitted_at
        )) FROM interview_feedback f
        JOIN users fu ON fu.id = f.interviewer_id
        WHERE f.interview_id = i.id) AS feedback,
        (SELECT json_build_object(
          'id', avs.id, 'status', avs.status,
          'currentIndex', avs.current_index, 'maxQuestions', avs.max_questions,
          'avgTechnical', avs.avg_technical, 'avgCommunication', avs.avg_communication,
          'avgConfidence', avs.avg_confidence,
          'report', avs.report, 'answers', avs.answers,
          'startedAt', avs.started_at, 'completedAt', avs.completed_at
        ) FROM ai_voice_sessions avs
        WHERE avs.interview_id = i.id
        ORDER BY avs.created_at DESC LIMIT 1) AS "aiVoiceSession"
      FROM interviews i
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      LEFT JOIN interview_sessions s ON s.interview_id = i.id
      WHERE i.id = $1
    `, [req.params.id]);

    if (rows.length === 0) return res.status(404).json({ error: "Interview not found" });
    res.json(rows[0]);
  } catch (err) {
    logger.error("Get interview error", err);
    res.status(500).json({ error: "Failed to get interview" });
  }
});

// ─── Schedule a new interview ───
router.post("/", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const {
      title, jobId, candidateId, scheduledAt, duration = 60,
      interviewType = "video", panelMembers = [], companyId,
    } = req.body;

    if (!title || !jobId || !candidateId || !scheduledAt) {
      return res.status(400).json({ error: "title, jobId, candidateId, and scheduledAt are required" });
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      const effectiveCompanyId = companyId || user?.companyId;

      // Create interview
      const { rows: [interview] } = await client.query(`
        INSERT INTO interviews (title, status, scheduled_at, job_id, candidate_id,
          duration, interview_type, created_by, company_id)
        VALUES ($1, 'scheduled', $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `, [title, scheduledAt, jobId, candidateId, duration, interviewType, user?.userId, effectiveCompanyId]);

      // Add panel members
      for (const member of panelMembers) {
        await client.query(`
          INSERT INTO interview_panels (interview_id, interviewer_id, role, is_lead)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (interview_id, interviewer_id) DO NOTHING
        `, [interview.id, member.userId, member.role || "interviewer", member.isLead || false]);
      }

      // Create video session with room
      const roomId = `interview-${interview.id}-${uuidv4().slice(0, 8)}`;
      await client.query(`
        INSERT INTO interview_sessions (interview_id, room_id, status)
        VALUES ($1, $2, 'scheduled')
      `, [interview.id, roomId]);

      // Create invitations for panel members
      for (const member of panelMembers) {
        const { rows: [uRow] } = await client.query(
          `SELECT email FROM users WHERE id = $1`, [member.userId]
        );
        if (uRow) {
          await client.query(`
            INSERT INTO interview_invitations
              (interview_id, invitee_user_id, invitee_email, invitee_role, status)
            VALUES ($1, $2, $3, $4, 'pending')
          `, [interview.id, member.userId, uRow.email, member.role || "interviewer"]);
        }
      }

      // Create invitation for candidate
      const { rows: [cRow] } = await client.query(
        `SELECT email FROM candidates WHERE id = $1`, [candidateId]
      );
      if (cRow) {
        await client.query(`
          INSERT INTO interview_invitations
            (interview_id, invitee_email, invitee_role, status)
          VALUES ($1, $2, 'candidate', 'pending')
        `, [interview.id, cRow.email]);
      }

      await client.query("COMMIT");

      // Publish event for notifications
      const { redis } = await import("../index");
      await redis.publish("interview:scheduled", JSON.stringify({
        interviewId: interview.id,
        jobId, candidateId, scheduledAt, panelMembers,
        roomId, createdBy: user?.userId,
      }));

      res.status(201).json({ ...interview, roomId, panelMembers });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error("Schedule interview error", err);
    res.status(500).json({ error: "Failed to schedule interview" });
  }
});

// ─── Schedule a pending interview ───
router.patch("/:id/schedule", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { scheduledAt, duration = 60, interviewType = "video", panelMembers = [] } = req.body;
    if (!scheduledAt) return res.status(400).json({ error: "scheduledAt is required" });

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      const { rows: [interview] } = await client.query(
        `UPDATE interviews SET scheduled_at = $1, status = 'scheduled', duration = $2,
          interview_type = $3, updated_at = NOW()
         WHERE id = $4 AND status = 'pending' RETURNING *`,
        [scheduledAt, duration, interviewType, req.params.id]
      );
      if (!interview) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Pending interview not found" });
      }

      // Add panel members
      for (const member of panelMembers) {
        await client.query(`
          INSERT INTO interview_panels (interview_id, interviewer_id, role, is_lead)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (interview_id, interviewer_id) DO NOTHING
        `, [interview.id, member.userId, member.role || "interviewer", member.isLead || false]);
      }

      // Create video session room if not exists
      const { rows: existingSessions } = await client.query(
        `SELECT id FROM interview_sessions WHERE interview_id = $1`, [interview.id]
      );
      let roomId: string;
      if (existingSessions.length === 0) {
        const { v4: uuidv4 } = await import("uuid");
        roomId = `interview-${interview.id}-${uuidv4().slice(0, 8)}`;
        await client.query(`
          INSERT INTO interview_sessions (interview_id, room_id, status) VALUES ($1, $2, 'scheduled')
        `, [interview.id, roomId]);
      } else {
        roomId = existingSessions[0].room_id;
      }

      // Create invitations for panel members
      for (const member of panelMembers) {
        const { rows: [uRow] } = await client.query(
          `SELECT email FROM users WHERE id = $1`, [member.userId]
        );
        if (uRow) {
          await client.query(`
            INSERT INTO interview_invitations (interview_id, invitee_user_id, invitee_email, invitee_role, status)
            VALUES ($1, $2, $3, $4, 'pending')
            ON CONFLICT DO NOTHING
          `, [interview.id, member.userId, uRow.email, member.role || "interviewer"]);
        }
      }

      await client.query("COMMIT");

      const { redis } = await import("../index");
      await redis.publish("interview:scheduled", JSON.stringify({
        interviewId: interview.id,
        jobId: interview.job_id, candidateId: interview.candidate_id,
        scheduledAt, panelMembers, roomId, createdBy: user?.userId,
      }));

      res.json({ ...interview, roomId });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error("Schedule pending interview error", err);
    res.status(500).json({ error: "Failed to schedule interview" });
  }
});

// ─── Reschedule interview ───
router.patch("/:id/reschedule", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { scheduledAt, reason } = req.body;
    if (!scheduledAt) return res.status(400).json({ error: "scheduledAt is required" });

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Get current schedule
      const { rows: [current] } = await client.query(
        `SELECT scheduled_at FROM interviews WHERE id = $1`, [req.params.id]
      );
      if (!current) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Interview not found" });
      }

      // Record reschedule history
      await client.query(`
        INSERT INTO interview_reschedules (interview_id, old_scheduled_at, new_scheduled_at, reason, rescheduled_by)
        VALUES ($1, $2, $3, $4, $5)
      `, [req.params.id, current.scheduled_at, scheduledAt, reason, user?.userId]);

      // Update interview
      const { rows: [updated] } = await client.query(`
        UPDATE interviews SET scheduled_at = $1, updated_at = NOW() WHERE id = $2 RETURNING *
      `, [scheduledAt, req.params.id]);

      // Reset invitation statuses to pending
      await client.query(`
        UPDATE interview_invitations SET status = 'pending', responded_at = NULL
        WHERE interview_id = $1
      `, [req.params.id]);

      await client.query("COMMIT");

      const { redis } = await import("../index");
      await redis.publish("interview:rescheduled", JSON.stringify({
        interviewId: req.params.id,
        oldScheduledAt: current.scheduled_at,
        newScheduledAt: scheduledAt,
        reason, rescheduledBy: user?.userId,
      }));

      res.json(updated);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error("Reschedule interview error", err);
    res.status(500).json({ error: "Failed to reschedule interview" });
  }
});

// ─── Cancel interview ───
router.patch("/:id/cancel", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { reason } = req.body;

    const { rows: [updated] } = await db.query(`
      UPDATE interviews SET status = 'cancelled', updated_at = NOW()
      WHERE id = $1 RETURNING *
    `, [req.params.id]);

    if (!updated) return res.status(404).json({ error: "Interview not found" });

    // Cancel session
    await db.query(`
      UPDATE interview_sessions SET status = 'cancelled'
      WHERE interview_id = $1
    `, [req.params.id]);

    const { redis } = await import("../index");
    await redis.publish("interview:cancelled", JSON.stringify({
      interviewId: req.params.id, reason, cancelledBy: user?.userId,
    }));

    res.json(updated);
  } catch (err) {
    logger.error("Cancel interview error", err);
    res.status(500).json({ error: "Failed to cancel interview" });
  }
});

// ─── Update panel (add/remove interviewers) ───
router.put("/:id/panel", async (req: Request, res: Response) => {
  try {
    const { panelMembers } = req.body;
    if (!Array.isArray(panelMembers)) {
      return res.status(400).json({ error: "panelMembers array required" });
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Remove existing panel
      await client.query(`DELETE FROM interview_panels WHERE interview_id = $1`, [req.params.id]);

      // Insert new panel
      for (const member of panelMembers) {
        await client.query(`
          INSERT INTO interview_panels (interview_id, interviewer_id, role, is_lead)
          VALUES ($1, $2, $3, $4)
        `, [req.params.id, member.userId, member.role || "interviewer", member.isLead || false]);
      }

      await client.query("COMMIT");

      // Fetch updated panel
      const { rows } = await client.query(`
        SELECT ip.*, u.first_name || ' ' || u.last_name AS name, u.email
        FROM interview_panels ip JOIN users u ON u.id = ip.interviewer_id
        WHERE ip.interview_id = $1
      `, [req.params.id]);

      res.json(rows);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error("Update panel error", err);
    res.status(500).json({ error: "Failed to update panel" });
  }
});

// ─── Respond to invitation ───
router.patch("/invitations/:invId/respond", async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!["accepted", "declined", "tentative"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const { rows: [inv] } = await db.query(`
      UPDATE interview_invitations SET status = $1, responded_at = NOW()
      WHERE id = $2 RETURNING *
    `, [status, req.params.invId]);

    if (!inv) return res.status(404).json({ error: "Invitation not found" });
    res.json(inv);
  } catch (err) {
    logger.error("Respond invitation error", err);
    res.status(500).json({ error: "Failed to respond to invitation" });
  }
});

// ─── Get invitations for interview ───
router.get("/:id/invitations", async (req: Request, res: Response) => {
  try {
    const { rows } = await db.query(`
      SELECT ii.*, u.first_name || ' ' || u.last_name AS "inviteeName"
      FROM interview_invitations ii
      LEFT JOIN users u ON u.id = ii.invitee_user_id
      WHERE ii.interview_id = $1
      ORDER BY ii.created_at
    `, [req.params.id]);

    res.json(rows);
  } catch (err) {
    logger.error("Get invitations error", err);
    res.status(500).json({ error: "Failed to get invitations" });
  }
});

// ─── Submit interview feedback ───
router.post("/:id/feedback", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const {
      technicalScore, communicationScore, problemSolvingScore,
      recommendation, comments,
    } = req.body;

    const { rows: [fb] } = await db.query(`
      INSERT INTO interview_feedback
        (interview_id, interviewer_id, technical_score, communication_score,
         problem_solving_score, recommendation, comments)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (interview_id, interviewer_id) DO UPDATE SET
        technical_score = EXCLUDED.technical_score,
        communication_score = EXCLUDED.communication_score,
        problem_solving_score = EXCLUDED.problem_solving_score,
        recommendation = EXCLUDED.recommendation,
        comments = EXCLUDED.comments,
        submitted_at = NOW()
      RETURNING *
    `, [req.params.id, user?.userId, technicalScore, communicationScore,
        problemSolvingScore, recommendation, comments]);

    res.status(201).json(fb);
  } catch (err) {
    logger.error("Submit feedback error", err);
    res.status(500).json({ error: "Failed to submit feedback" });
  }
});

// ─── Get interviewers (for panel picker) ───
router.get("/interviewers/search", async (req: Request, res: Response) => {
  try {
    const { q, companyId } = req.query;
    const user = (req as any).user;
    const effectiveCompany = companyId || user?.companyId;

    let query = `
      SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email,
        r.name AS role
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE u.status = 'active'
        AND r.name IN ('engineer', 'manager', 'recruiter', 'hr')
    `;
    const params: any[] = [];
    let idx = 1;

    if (effectiveCompany) {
      query += ` AND u.company_id = $${idx++}`;
      params.push(effectiveCompany);
    }
    if (q) {
      query += ` AND (u.first_name ILIKE $${idx} OR u.last_name ILIKE $${idx} OR u.email ILIKE $${idx})`;
      params.push(`%${q}%`);
      idx++;
    }

    query += ` ORDER BY u.first_name LIMIT 50`;

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    logger.error("Search interviewers error", err);
    res.status(500).json({ error: "Failed to search interviewers" });
  }
});

export { router as schedulingRouter };
