import { Router, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";
import { AuthRequest } from "../middleware/auth";

const router = Router();

// ─── Create question ───
router.post("/", async (req: AuthRequest, res: Response) => {
  try {
    const { test_id, problem_statement, difficulty, language_support, starter_code, test_cases, max_score, position } = req.body;
    if (!test_id || !problem_statement) {
      return res.status(400).json({ error: "test_id and problem_statement are required" });
    }

    // Verify test belongs to company
    const { rows: [test] } = await db.query(
      "SELECT id FROM coding_tests WHERE id = $1 AND company_id = $2",
      [test_id, req.user!.companyId]
    );
    if (!test) return res.status(404).json({ error: "Test not found" });

    const { rows: [question] } = await db.query(`
      INSERT INTO coding_questions (test_id, problem_statement, difficulty, language_support, starter_code, test_cases, max_score, position)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      test_id,
      problem_statement,
      difficulty || "medium",
      language_support || ["python", "javascript", "java", "cpp", "go"],
      JSON.stringify(starter_code || {}),
      JSON.stringify(test_cases || []),
      max_score || 100,
      position || 0,
    ]);

    res.status(201).json(question);
  } catch (err) {
    logger.error("Create question error", err);
    res.status(500).json({ error: "Failed to create question" });
  }
});

// ─── Update question ───
router.put("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { problem_statement, difficulty, language_support, starter_code, test_cases, max_score, position } = req.body;

    // Verify ownership
    const { rows: [existing] } = await db.query(`
      SELECT cq.id FROM coding_questions cq
      JOIN coding_tests ct ON ct.id = cq.test_id
      WHERE cq.id = $1 AND ct.company_id = $2
    `, [req.params.id, req.user!.companyId]);
    if (!existing) return res.status(404).json({ error: "Question not found" });

    const { rows: [question] } = await db.query(`
      UPDATE coding_questions
      SET problem_statement = COALESCE($1, problem_statement),
          difficulty = COALESCE($2, difficulty),
          language_support = COALESCE($3, language_support),
          starter_code = COALESCE($4, starter_code),
          test_cases = COALESCE($5, test_cases),
          max_score = COALESCE($6, max_score),
          position = COALESCE($7, position)
      WHERE id = $8
      RETURNING *
    `, [
      problem_statement,
      difficulty,
      language_support,
      starter_code ? JSON.stringify(starter_code) : null,
      test_cases ? JSON.stringify(test_cases) : null,
      max_score,
      position,
      req.params.id,
    ]);

    res.json(question);
  } catch (err) {
    logger.error("Update question error", err);
    res.status(500).json({ error: "Failed to update question" });
  }
});

// ─── Delete question ───
router.delete("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { rowCount } = await db.query(`
      DELETE FROM coding_questions cq
      USING coding_tests ct
      WHERE cq.id = $1 AND cq.test_id = ct.id AND ct.company_id = $2
    `, [req.params.id, req.user!.companyId]);

    if (!rowCount) return res.status(404).json({ error: "Question not found" });
    res.json({ deleted: true });
  } catch (err) {
    logger.error("Delete question error", err);
    res.status(500).json({ error: "Failed to delete question" });
  }
});

// ─── Reorder questions ───
router.put("/reorder/:testId", async (req: AuthRequest, res: Response) => {
  try {
    const { order } = req.body; // [{ id: string, position: number }]
    if (!Array.isArray(order)) return res.status(400).json({ error: "order array required" });

    // Verify test ownership
    const { rows: [test] } = await db.query(
      "SELECT id FROM coding_tests WHERE id = $1 AND company_id = $2",
      [req.params.testId, req.user!.companyId]
    );
    if (!test) return res.status(404).json({ error: "Test not found" });

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (const item of order) {
        await client.query(
          "UPDATE coding_questions SET position = $1 WHERE id = $2 AND test_id = $3",
          [item.position, item.id, req.params.testId]
        );
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }

    res.json({ updated: true });
  } catch (err) {
    logger.error("Reorder questions error", err);
    res.status(500).json({ error: "Failed to reorder questions" });
  }
});

export { router as questionsRouter };
