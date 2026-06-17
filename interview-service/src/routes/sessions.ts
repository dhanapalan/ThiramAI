import { Router, Request, Response } from "express";
import { db, redis } from "../index";
import { logger } from "../logger";

const router = Router();

// ─── Get all active (in-progress) sessions ───
router.get("/active", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { rows } = await db.query(`
      SELECT s.id, s.interview_id, s.room_id, s.status, s.start_time,
        i.title, i.scheduled_at, i.duration, i.interview_type,
        i.company_id,
        c.first_name || ' ' || c.last_name AS "candidateName",
        c.email AS "candidateEmail",
        j.title AS "jobTitle",
        (SELECT json_agg(json_build_object(
          'id', sp.id, 'userId', sp.user_id, 'role', sp.role,
          'displayName', sp.display_name, 'joinedAt', sp.joined_at
        )) FROM session_participants sp
        WHERE sp.session_id = s.id AND sp.left_at IS NULL) AS participants,
        (SELECT json_agg(json_build_object(
          'interviewerId', ip.interviewer_id,
          'name', u.first_name || ' ' || u.last_name,
          'role', ip.role, 'isLead', ip.is_lead
        )) FROM interview_panels ip
        JOIN users u ON u.id = ip.interviewer_id
        WHERE ip.interview_id = i.id) AS panel
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      WHERE s.status = 'in_progress'
        AND i.company_id = $1
      ORDER BY s.start_time ASC
    `, [user.companyId]);

    // Enrich with live participant count from Redis
    const enriched = await Promise.all(rows.map(async (s: any) => {
      const redisParticipants = await redis.hgetall(`room:${s.room_id}:participants`).catch(() => ({}));
      return {
        ...s,
        liveParticipantCount: Object.keys(redisParticipants).length,
      };
    }));

    res.json(enriched);
  } catch (err) {
    logger.error("Get active sessions error", err);
    res.status(500).json({ error: "Failed to get active sessions" });
  }
});

// ─── Get all sessions (active + scheduled for today) ───
router.get("/today", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { rows } = await db.query(`
      SELECT s.id, s.interview_id, s.room_id, s.status, s.start_time,
        i.title, i.scheduled_at, i.duration, i.interview_type,
        c.first_name || ' ' || c.last_name AS "candidateName",
        j.title AS "jobTitle",
        (SELECT count(*) FROM session_participants sp
         WHERE sp.session_id = s.id AND sp.left_at IS NULL) AS "participantCount"
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      WHERE i.company_id = $1
        AND s.status IN ('scheduled', 'in_progress')
        AND i.scheduled_at::date = CURRENT_DATE
      ORDER BY i.scheduled_at ASC
    `, [user.companyId]);

    res.json(rows);
  } catch (err) {
    logger.error("Get today sessions error", err);
    res.status(500).json({ error: "Failed to get sessions" });
  }
});

// ─── Get session by interview ID ───
router.get("/interview/:interviewId", async (req: Request, res: Response) => {
  try {
    const { rows: [session] } = await db.query(`
      SELECT s.*, i.title, i.scheduled_at, i.duration, i.interview_type,
        c.first_name || ' ' || c.last_name AS "candidateName",
        j.title AS "jobTitle",
        (SELECT json_agg(json_build_object(
          'id', sp.id, 'userId', sp.user_id, 'role', sp.role,
          'displayName', sp.display_name, 'joinedAt', sp.joined_at, 'leftAt', sp.left_at
        )) FROM session_participants sp WHERE sp.session_id = s.id) AS participants
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      WHERE s.interview_id = $1
    `, [req.params.interviewId]);

    if (!session) return res.status(404).json({ error: "Session not found" });
    res.json(session);
  } catch (err) {
    logger.error("Get session error", err);
    res.status(500).json({ error: "Failed to get session" });
  }
});

// ─── Get session by room ID (for joining) ───
router.get("/room/:roomId", async (req: Request, res: Response) => {
  try {
    const { rows: [session] } = await db.query(`
      SELECT s.id, s.interview_id, s.room_id, s.status, i.title, i.scheduled_at,
        i.candidate_id, i.job_id, i.interview_type, i.duration,
        i.company_id,
        c.first_name || ' ' || c.last_name AS "candidateName",
        comp.name AS "companyName",
        j.title AS "jobTitle"
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN companies comp ON comp.id = i.company_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      LEFT JOIN jobs j ON j.id = i.job_id
      WHERE s.room_id = $1
    `, [req.params.roomId]);

    if (!session) return res.status(404).json({ error: "Room not found" });

    // Attach company's public Vapi key from company_settings (safe to expose — it's a public key)
    const { rows: csRows } = await db.query(
      `SELECT ai_settings FROM company_settings WHERE company_id = $1`,
      [session.company_id]
    ).catch(() => ({ rows: [] as any[] }));
    const vapiPublicKey = csRows[0]?.ai_settings?.vapi_public_key || null;

    res.json({ ...session, vapiPublicKey });
  } catch (err) {
    logger.error("Get room error", err);
    res.status(500).json({ error: "Failed to get room" });
  }
});

// ─── Start session ───
router.patch("/:sessionId/start", async (req: Request, res: Response) => {
  try {
    const { rows: [session] } = await db.query(`
      UPDATE interview_sessions
      SET status = 'in_progress', start_time = NOW()
      WHERE id = $1 AND status = 'scheduled'
      RETURNING *
    `, [req.params.sessionId]);

    if (!session) return res.status(404).json({ error: "Session not found or already started" });

    // Also update interview status
    await db.query(`
      UPDATE interviews SET status = 'in_progress', updated_at = NOW()
      WHERE id = $1
    `, [session.interview_id]);

    const { rows: [sessionDetail] } = await db.query(`
      SELECT s.id, i.title, i.interview_type,
             c.first_name || ' ' || c.last_name AS "candidateName",
             c.email AS "candidateEmail"
      FROM interview_sessions s
      JOIN interviews i ON i.id = s.interview_id
      LEFT JOIN candidates c ON c.id = i.candidate_id
      WHERE s.id = $1
    `, [session.id]);
    await redis.publish("session:started", JSON.stringify({
      sessionId: session.id, 
      interviewId: session.interview_id, 
      roomId: session.room_id,
      title: sessionDetail?.title || session.title,
      candidateName: sessionDetail?.candidateName,
      candidateEmail: sessionDetail?.candidateEmail,
      type: sessionDetail?.interview_type
    }));

    res.json(session);
  } catch (err) {
    logger.error("Start session error", err);
    res.status(500).json({ error: "Failed to start session" });
  }
});

// ─── End session ───
router.patch("/:sessionId/end", async (req: Request, res: Response) => {
  try {
    const { recordingUrl, transcript } = req.body;

    const { rows: [session] } = await db.query(`
      UPDATE interview_sessions
      SET status = 'completed', end_time = NOW(),
          recording_url = COALESCE($2, recording_url)
      WHERE id = $1 AND status = 'in_progress'
      RETURNING *
    `, [req.params.sessionId, recordingUrl]);

    if (!session) return res.status(404).json({ error: "Session not found or not in progress" });

    // Update interview status
    await db.query(`
      UPDATE interviews SET status = 'completed', updated_at = NOW()
      WHERE id = $1
    `, [session.interview_id]);

    // Mark all participants as left
    await db.query(`
      UPDATE session_participants SET left_at = NOW()
      WHERE session_id = $1 AND left_at IS NULL
    `, [req.params.sessionId]);

    await redis.publish("session:ended", JSON.stringify({
      sessionId: session.id, interviewId: session.interview_id,
    }));

    // Trigger AI Analysis in background
    const aiServiceUrl = process.env.AI_SERVICE_URL || "http://ai-services:8000";
    const triggerAnalysis = async () => {
      try {
        const http = await import("http");
        const url = new URL(aiServiceUrl);
        const postData = JSON.stringify({
          interview_id: session.id,
          candidate_id: session.candidate_id, // Note: session object should have candidate_id if joined correctly, else it picks from DB in ai-service
          transcript: transcript || "Mock transcript: The candidate discussed their experience with technical architecture and system design. They showed strong communication skills and answered most questions correctly."
        });

        const options = {
          hostname: url.hostname,
          port: url.port || 80,
          path: "/",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(postData)
          }
        };

        const reqAi = http.request(options, (resAi) => {
          let data = "";
          resAi.on("data", (chunk) => data += chunk);
          resAi.on("end", () => {
            logger.info(`AI analysis triggered for session ${session.id}. Status: ${resAi.statusCode}`);
          });
        });

        reqAi.on("error", (e) => {
          logger.error(`AI analysis trigger failed for session ${session.id}: ${e.message}`);
        });

        reqAi.write(postData);
        reqAi.end();
      } catch (e: any) {
        logger.error(`Background AI trigger setup failed: ${e.message}`);
      }
    };

    triggerAnalysis().catch(err => logger.error("Background AI analysis error", err));

    res.json(session);
  } catch (err) {
    logger.error("End session error", err);
    res.status(500).json({ error: "Failed to end session" });
  }
});

// ─── Join session (register participant) ───
router.post("/:sessionId/join", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { role = "interviewer", displayName } = req.body;
    const identifier = user?.userId || user?.candidateId || "guest";

    const { rows: [participant] } = await db.query(`
      INSERT INTO session_participants (session_id, user_id, role, display_name, joined_at)
      VALUES ($1, $2, $3, $4, NOW())
      RETURNING *
    `, [req.params.sessionId, user?.userId || null, role, displayName || user?.email]);

    await redis.publish("session:participant-joined", JSON.stringify({
      sessionId: req.params.sessionId, participantId: participant.id,
      userId: identifier, displayName: participant.display_name,
    }));

    res.status(201).json(participant);
  } catch (err) {
    logger.error("Join session error", err);
    res.status(500).json({ error: "Failed to join session" });
  }
});

// ─── Leave session ───
router.patch("/:sessionId/leave", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const identifier = user?.userId || user?.candidateId;

    const { rows: [p] } = await db.query(`
      UPDATE session_participants SET left_at = NOW()
      WHERE session_id = $1 AND (user_id = $2 OR user_id IS NULL) AND left_at IS NULL
      RETURNING *
    `, [req.params.sessionId, identifier]);

    if (!p) return res.status(404).json({ error: "Participant not found" });
    res.json(p);
  } catch (err) {
    logger.error("Leave session error", err);
    res.status(500).json({ error: "Failed to leave session" });
  }
});

export { router as sessionsRouter };
