import { Router, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";
import { AuthRequest } from "../middleware/auth";
import { v4 as uuid } from "uuid";

const router = Router();

// ─── List tests for company ───
router.get("/", async (req: AuthRequest, res: Response) => {
  try {
    const { page = "1", limit = "20", job_id, is_active } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    // Build WHERE params separately so they can be reused for the COUNT query
    const whereParams: unknown[] = [req.user!.companyId];
    let where = "WHERE ct.company_id = $1";
    let idx = 2;

    if (job_id) { where += ` AND ct.job_id = $${idx++}`; whereParams.push(job_id); }
    if (is_active !== undefined) { where += ` AND ct.is_active = $${idx++}`; whereParams.push(is_active === "true"); }

    const limitIdx = idx;
    const offsetIdx = idx + 1;
    const mainParams = [...whereParams, Number(limit), offset];

    const { rows } = await db.query(`
      SELECT ct.*,
        j.title AS job_title,
        u.first_name || ' ' || u.last_name AS created_by_name,
        (SELECT count(*) FROM coding_questions cq WHERE cq.test_id = ct.id) AS question_count,
        (SELECT count(*) FROM coding_test_sessions cs WHERE cs.test_id = ct.id) AS session_count
      FROM coding_tests ct
      LEFT JOIN jobs j ON j.id = ct.job_id
      LEFT JOIN users u ON u.id = ct.created_by
      ${where}
      ORDER BY ct.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `, mainParams);

    const { rows: [{ count }] } = await db.query(
      `SELECT count(*) FROM coding_tests ct ${where}`,
      whereParams
    );

    res.json({ tests: rows, total: Number(count), page: Number(page), limit: Number(limit) });
  } catch (err) {
    logger.error("List tests error", err);
    res.status(500).json({ error: "Failed to list tests" });
  }
});

// ─── Get single test with questions ───
router.get("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { rows: [test] } = await db.query(`
      SELECT ct.*,
        j.title AS job_title,
        u.first_name || ' ' || u.last_name AS created_by_name
      FROM coding_tests ct
      LEFT JOIN jobs j ON j.id = ct.job_id
      LEFT JOIN users u ON u.id = ct.created_by
      WHERE ct.id = $1 AND ct.company_id = $2
    `, [req.params.id, req.user!.companyId]);

    if (!test) return res.status(404).json({ error: "Test not found" });

    const { rows: questions } = await db.query(`
      SELECT * FROM coding_questions WHERE test_id = $1 ORDER BY position ASC
    `, [test.id]);

    const { rows: sessions } = await db.query(`
      SELECT cs.*, c.first_name || ' ' || c.last_name AS candidate_name, c.email AS candidate_email
      FROM coding_test_sessions cs
      JOIN candidates c ON c.id = cs.candidate_id
      WHERE cs.test_id = $1
      ORDER BY cs.created_at DESC
    `, [test.id]);

    res.json({ ...test, questions, sessions });
  } catch (err) {
    logger.error("Get test error", err);
    res.status(500).json({ error: "Failed to get test" });
  }
});

// ─── Create test ───
router.post("/", async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, time_limit = 3600, job_id } = req.body;
    if (!title) return res.status(400).json({ error: "Title is required" });

    const { rows: [test] } = await db.query(`
      INSERT INTO coding_tests (title, description, time_limit, job_id, company_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [title, description, time_limit, job_id || null, req.user!.companyId, req.user!.userId]);

    res.status(201).json(test);
  } catch (err) {
    logger.error("Create test error", err);
    res.status(500).json({ error: "Failed to create test" });
  }
});

// ─── Update test ───
router.put("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, time_limit, job_id, is_active } = req.body;

    const { rows: [test] } = await db.query(`
      UPDATE coding_tests
      SET title = COALESCE($1, title),
          description = COALESCE($2, description),
          time_limit = COALESCE($3, time_limit),
          job_id = $4,
          is_active = COALESCE($5, is_active)
      WHERE id = $6 AND company_id = $7
      RETURNING *
    `, [title, description, time_limit, job_id || null, is_active, req.params.id, req.user!.companyId]);

    if (!test) return res.status(404).json({ error: "Test not found" });
    res.json(test);
  } catch (err) {
    logger.error("Update test error", err);
    res.status(500).json({ error: "Failed to update test" });
  }
});

// ─── Delete test ───
router.delete("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { rowCount } = await db.query(
      "DELETE FROM coding_tests WHERE id = $1 AND company_id = $2",
      [req.params.id, req.user!.companyId]
    );
    if (!rowCount) return res.status(404).json({ error: "Test not found" });
    res.json({ deleted: true });
  } catch (err) {
    logger.error("Delete test error", err);
    res.status(500).json({ error: "Failed to delete test" });
  }
});

// ─── Invite candidate to test ───
router.post("/:id/invite", async (req: AuthRequest, res: Response) => {
  try {
    const { candidate_id } = req.body;
    if (!candidate_id) return res.status(400).json({ error: "candidate_id required" });

    const inviteToken = uuid();
    const { rows: [session] } = await db.query(`
      INSERT INTO coding_test_sessions (test_id, candidate_id, invite_token, status)
      VALUES ($1, $2, $3, 'in_progress')
      ON CONFLICT (test_id, candidate_id) DO UPDATE SET invite_token = $3
      RETURNING *
    `, [req.params.id, candidate_id, inviteToken]);

    res.status(201).json({ ...session, inviteToken });
  } catch (err) {
    logger.error("Invite candidate error", err);
    res.status(500).json({ error: "Failed to invite candidate" });
  }
});

// ─── Get submissions for a test ───
router.get("/:id/submissions", async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(`
      SELECT cs.*, cq.problem_statement, cq.difficulty, cq.max_score,
        c.first_name || ' ' || c.last_name AS candidate_name,
        c.email AS candidate_email
      FROM coding_submissions cs
      JOIN coding_questions cq ON cq.id = cs.question_id
      JOIN candidates c ON c.id = cs.candidate_id
      WHERE cq.test_id = $1
      ORDER BY cs.submitted_at DESC
    `, [req.params.id]);

    res.json(rows);
  } catch (err) {
    logger.error("Get submissions error", err);
    res.status(500).json({ error: "Failed to get submissions" });
  }
});

export { router as testsRouter };
