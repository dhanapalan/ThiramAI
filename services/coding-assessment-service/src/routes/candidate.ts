import { Router, Response } from "express";
import { db, redis } from "../index";
import { logger } from "../logger";
import { AuthRequest } from "../middleware/auth";

const router = Router();

// ─── Start / resume a test session via invite token ───
router.post("/start", async (req: AuthRequest, res: Response) => {
  try {
    const { invite_token } = req.body;
    if (!invite_token) return res.status(400).json({ error: "invite_token required" });

    const { rows: [session] } = await db.query(`
      SELECT cs.*, ct.title AS test_title, ct.description AS test_description,
             ct.time_limit, ct.company_id
      FROM coding_test_sessions cs
      JOIN coding_tests ct ON ct.id = cs.test_id
      WHERE cs.invite_token = $1 AND cs.candidate_id = $2
    `, [invite_token, req.candidate!.candidateId]);

    if (!session) return res.status(404).json({ error: "Invalid invite token" });

    if (session.status === "submitted" || session.status === "timed_out") {
      return res.status(400).json({ error: "Test already completed" });
    }

    // If first start, record started_at
    if (!session.started_at || session.status !== "in_progress") {
      await db.query(
        "UPDATE coding_test_sessions SET started_at = NOW(), status = 'in_progress' WHERE id = $1",
        [session.id]
      );

      // Publish session started event for real-time monitor
      redis.publish("coding-session:started", JSON.stringify({
        sessionId: session.id,
        testId: session.test_id,
        testTitle: session.test_title,
        candidateId: req.candidate!.candidateId,
        candidateName: session.candidate_name,
        candidateEmail: session.candidate_email,
        companyId: session.company_id,
        startedAt: new Date().toISOString()
      })).catch(err => logger.error("Redis publish error (coding-session:started):", err));
    }

    // Check if timed out
    if (session.started_at) {
      const elapsed = (Date.now() - new Date(session.started_at).getTime()) / 1000;
      if (elapsed > session.time_limit) {
        await db.query(
          "UPDATE coding_test_sessions SET status = 'timed_out', finished_at = NOW() WHERE id = $1",
          [session.id]
        );
        return res.status(400).json({ error: "Test time has expired" });
      }
    }

    // Get questions (without hidden test case details)
    const { rows: questions } = await db.query(`
      SELECT id, problem_statement, difficulty, language_support, starter_code, max_score, position,
        (SELECT json_agg(json_build_object('input', tc->>'input', 'expected_output', tc->>'expected_output'))
         FROM jsonb_array_elements(test_cases) tc
         WHERE (tc->>'is_hidden')::boolean IS NOT TRUE
        ) AS visible_test_cases
      FROM coding_questions
      WHERE test_id = $1
      ORDER BY position ASC
    `, [session.test_id]);

    // Get existing submissions for resume
    const { rows: submissions } = await db.query(`
      SELECT question_id, code, language, score, test_results, status
      FROM coding_submissions
      WHERE candidate_id = $1 AND session_id = $2 AND status = 'submitted'
    `, [req.candidate!.candidateId, session.id]);

    const remainingSeconds = session.started_at
      ? Math.max(0, session.time_limit - Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000))
      : session.time_limit;

    // Map visible_test_cases → test_cases so the frontend Question interface matches
    const mappedQuestions = questions.map((q: any) => ({
      ...q,
      test_cases: q.visible_test_cases ?? [],
    }));

    res.json({
      session_id: session.id,
      test_id: session.test_id,
      test_title: session.test_title,
      test_description: session.test_description,
      time_limit: session.time_limit,
      remaining_seconds: remainingSeconds,
      started_at: session.started_at,
      questions: mappedQuestions,
      existing_submissions: submissions ?? [],
    });
  } catch (err) {
    logger.error("Start test error", err);
    res.status(500).json({ error: "Failed to start test" });
  }
});

// ─── Finish / submit entire test ───
router.post("/finish", async (req: AuthRequest, res: Response) => {
  try {
    const { session_id } = req.body;
    if (!session_id) return res.status(400).json({ error: "session_id required" });

    // Verify session
    const { rows: [session] } = await db.query(
      "SELECT id, test_id FROM coding_test_sessions WHERE id = $1 AND candidate_id = $2 AND status = 'in_progress'",
      [session_id, req.candidate!.candidateId]
    );
    if (!session) return res.status(404).json({ error: "Session not found or already submitted" });

    // Calculate total score
    const { rows: scores } = await db.query(`
      SELECT COALESCE(SUM(cs.score), 0) AS total_score,
             COALESCE(SUM(cq.max_score), 0) AS max_score
      FROM coding_submissions cs
      JOIN coding_questions cq ON cq.id = cs.question_id
      WHERE cs.session_id = $1 AND cs.status = 'submitted'
    `, [session_id]);

    const totalScore = Number(scores[0]?.total_score || 0);
    const maxScore = Number(scores[0]?.max_score || 0);

    await db.query(`
      UPDATE coding_test_sessions
      SET status = 'submitted', finished_at = NOW(), total_score = $2, max_score = $3
      WHERE id = $1
    `, [session_id, totalScore, maxScore]);

    // Publish session finished event
    redis.publish("coding-session:finished", JSON.stringify({
      sessionId: session_id,
      status: "submitted",
      totalScore,
      maxScore,
      finishedAt: new Date().toISOString()
    })).catch(err => logger.error("Redis publish error (coding-session:finished):", err));

    res.json({ status: "submitted", total_score: totalScore, max_score: maxScore });
  } catch (err) {
    logger.error("Finish test error", err);
    res.status(500).json({ error: "Failed to finish test" });
  }
});

// ─── Get my coding test sessions ───
router.get("/sessions", async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(`
      SELECT cs.id, cs.test_id, cs.status, cs.started_at, cs.finished_at,
             cs.total_score, cs.max_score, cs.invite_token,
             ct.title AS test_title, ct.time_limit,
             co.name AS company_name
      FROM coding_test_sessions cs
      JOIN coding_tests ct ON ct.id = cs.test_id
      LEFT JOIN companies co ON co.id = ct.company_id
      WHERE cs.candidate_id = $1
      ORDER BY cs.created_at DESC
    `, [req.candidate!.candidateId]);

    res.json(rows);
  } catch (err) {
    logger.error("Get sessions error", err);
    res.status(500).json({ error: "Failed to get sessions" });
  }
});

export { router as candidateRouter };
