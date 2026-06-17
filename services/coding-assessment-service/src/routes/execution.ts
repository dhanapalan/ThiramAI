import { Router, Request, Response } from "express";
import { db } from "../index";
import { logger } from "../logger";
import { authenticate, authenticateCandidate, AuthRequest } from "../middleware/auth";
import { executeCode, runTestCases, getSupportedLanguages, getLanguageId } from "../judge0";

const router = Router();

// ─── Get supported languages ───
router.get("/languages", (_req: Request, res: Response) => {
  res.json(getSupportedLanguages());
});

// ─── Run code (no test cases, just execute with stdin) — staff ───
router.post("/run", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { code, language, stdin } = req.body;
    if (!code || !language) return res.status(400).json({ error: "code and language required" });
    if (!getLanguageId(language)) return res.status(400).json({ error: `Unsupported language: ${language}` });

    const result = await executeCode(code, language, stdin || "");
    res.json(result);
  } catch (err: any) {
    logger.error("Run code error", err);
    res.status(500).json({ error: err.message || "Execution failed" });
  }
});

// ─── Run code — candidate ───
router.post("/candidate-run", authenticateCandidate, async (req: AuthRequest, res: Response) => {
  try {
    const { code, language, stdin, question_id, session_id } = req.body;
    if (!code || !language) return res.status(400).json({ error: "code and language required" });
    if (!getLanguageId(language)) return res.status(400).json({ error: `Unsupported language: ${language}` });

    // Verify session belongs to candidate and is active
    if (session_id) {
      const { rows: [session] } = await db.query(
        "SELECT id FROM coding_test_sessions WHERE id = $1 AND candidate_id = $2 AND status = 'in_progress'",
        [session_id, req.candidate!.candidateId]
      );
      if (!session) return res.status(403).json({ error: "Invalid or expired test session" });
    }

    const result = await executeCode(code, language, stdin || "");

    // Save as a "run" (not a final submission)
    if (question_id && session_id) {
      await db.query(`
        INSERT INTO coding_submissions (candidate_id, question_id, session_id, code, language, execution_time, memory_used, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'run')
      `, [
        req.candidate!.candidateId,
        question_id,
        session_id,
        code,
        language,
        result.time ? Math.round(parseFloat(result.time) * 1000) : null,
        result.memory,
      ]);
    }

    res.json(result);
  } catch (err: any) {
    logger.error("Candidate run error", err);
    res.status(500).json({ error: err.message || "Execution failed" });
  }
});

// ─── Submit code against test cases — candidate ───
router.post("/candidate-submit", authenticateCandidate, async (req: AuthRequest, res: Response) => {
  try {
    const { code, language, question_id, session_id } = req.body;
    if (!code || !language || !question_id || !session_id) {
      return res.status(400).json({ error: "code, language, question_id, session_id required" });
    }

    // Verify session
    const { rows: [session] } = await db.query(
      "SELECT id, test_id FROM coding_test_sessions WHERE id = $1 AND candidate_id = $2 AND status = 'in_progress'",
      [session_id, req.candidate!.candidateId]
    );
    if (!session) return res.status(403).json({ error: "Invalid or expired test session" });

    // Get question test cases
    const { rows: [question] } = await db.query(
      "SELECT test_cases, max_score FROM coding_questions WHERE id = $1 AND test_id = $2",
      [question_id, session.test_id]
    );
    if (!question) return res.status(404).json({ error: "Question not found" });

    const testCases = question.test_cases || [];
    const { results, passed, total, score } = await runTestCases(code, language, testCases);

    // Calculate weighted score based on max_score
    const weightedScore = total > 0
      ? Math.round((passed / total) * (question.max_score || 100) * 100) / 100
      : 0;

    // Determine max execution time and memory
    const maxTime = Math.max(...results.map((r) => r.time ? Math.round(parseFloat(r.time) * 1000) : 0), 0);
    const maxMemory = Math.max(...results.map((r) => r.memory || 0), 0);

    // Upsert submission
    const { rows: [submission] } = await db.query(`
      INSERT INTO coding_submissions (candidate_id, question_id, session_id, code, language, execution_time, memory_used, test_results, score, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'submitted')
      ON CONFLICT (candidate_id, question_id)
        WHERE status = 'submitted'
      DO UPDATE SET code = $4, language = $5, execution_time = $6, memory_used = $7,
                    test_results = $8, score = $9, submitted_at = NOW()
      RETURNING *
    `, [
      req.candidate!.candidateId,
      question_id,
      session_id,
      code,
      language,
      maxTime || null,
      maxMemory || null,
      JSON.stringify(results),
      weightedScore,
    ]);

    // Return results (hide hidden test case details)
    const visibleResults = results.map((r, i) => {
      const tc = testCases[i];
      if (tc?.is_hidden) {
        return { passed: r.passed, time: r.time, memory: r.memory, hidden: true };
      }
      return r;
    });

    res.json({
      submission_id: submission.id,
      score: weightedScore,
      maxScore: question.max_score || 100,
      passed,
      total,
      results: visibleResults,
    });
  } catch (err: any) {
    logger.error("Candidate submit error", err);
    res.status(500).json({ error: err.message || "Submission failed" });
  }
});

// ─── Test code against test cases — staff preview ───
router.post("/test", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { code, language, test_cases } = req.body;
    if (!code || !language || !test_cases) {
      return res.status(400).json({ error: "code, language, test_cases required" });
    }

    const { results, passed, total, score } = await runTestCases(code, language, test_cases);
    res.json({ results, passed, total, score });
  } catch (err: any) {
    logger.error("Test execution error", err);
    res.status(500).json({ error: err.message || "Execution failed" });
  }
});

export { router as executionRouter };
