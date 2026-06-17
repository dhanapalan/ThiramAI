import { Router, Response } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { parse as csvParse } from "csv-parse/sync";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requireAnyPermission,
  requirePermission,
} from "../middleware/auth";

// Memory storage — we parse immediately, never touch disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    const ok = /\.(csv|xlsx|xls)$/i.test(file.originalname) ||
      ["text/csv", "application/vnd.ms-excel",
       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"].includes(file.mimetype);
    if (!ok) { cb(new Error("Only CSV or Excel files are allowed")); return; }
    cb(null, true);
  },
});

/** Normalise a raw row object (from CSV or XLSX) into a question payload */
function normaliseRow(row: Record<string, unknown>) {
  const str = (k: string) =>
    (row[k] ?? row[k.toLowerCase()] ?? row[k.toUpperCase()] ?? "")?.toString().trim();

  const question_text   = str("question_text") || str("question") || str("Question");
  const category        = str("category")       || "technical";
  const difficulty      = str("difficulty")     || "medium";
  const expected_answer = str("expected_answer") || str("ideal_answer") || str("answer");
  const follow_up       = str("follow_up")      || str("followup") || str("follow up");
  const time_limit_s    = parseInt(str("time_limit_s") || str("time_limit") || "120") || 120;
  const score_weight    = parseFloat(str("score_weight") || str("weight") || "1") || 1;
  const tags            = str("tags") ? str("tags").split(/[,;]/).map(t => t.trim()).filter(Boolean) : [];

  return { question_text, category, difficulty, expected_answer, follow_up, time_limit_s, score_weight, tags };
}

export const questionBanksRouter = Router();
questionBanksRouter.use(authenticate);

const VIEW  = requireAnyPermission("view_jobs", "manage_assessments", "view_assessments");
const WRITE = requirePermission("create_job");   // reuse job-management permission

// ── GET /question-banks — list banks for company (optionally filtered by jobId) ──
questionBanksRouter.get("/", VIEW, async (req: AuthRequest, res: Response) => {
  try {
    const { jobId } = req.query as Record<string, string>;
    const companyId = req.user!.companyId;

    const params: unknown[] = [companyId];
    let extra = "";
    if (jobId) {
      params.push(jobId);
      extra = `AND (qb.job_id = $2 OR qb.job_id IS NULL)`;
    }

    const { rows } = await db.query(
      `SELECT qb.*,
              u.first_name || ' ' || u.last_name AS created_by_name,
              j.title AS job_title,
              COUNT(qbi.id)::int AS question_count
       FROM   question_banks qb
       LEFT JOIN users u  ON u.id  = qb.created_by
       LEFT JOIN jobs  j  ON j.id  = qb.job_id
       LEFT JOIN question_bank_items qbi ON qbi.bank_id = qb.id AND qbi.is_active = TRUE
       WHERE  qb.company_id = $1 AND qb.is_active = TRUE ${extra}
       GROUP BY qb.id, u.first_name, u.last_name, j.title
       ORDER BY qb.created_at DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    logger.error("List question banks error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /question-banks — create a bank ──
questionBanksRouter.post("/", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    const { name, description, jobId } = req.body;
    if (!name?.trim()) {
      res.status(400).json({ error: "name is required" });
      return;
    }
    const companyId = req.user!.companyId;
    if (!companyId) { res.status(400).json({ error: "No company" }); return; }

    const { rows } = await db.query(
      `INSERT INTO question_banks (company_id, job_id, name, description, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [companyId, jobId || null, name.trim(), description || null, req.user!.userId]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    logger.error("Create question bank error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /question-banks/:bankId — bank detail + all questions ──
questionBanksRouter.get("/:bankId", VIEW, async (req: AuthRequest, res: Response) => {
  try {
    const { rows: bankRows } = await db.query(
      `SELECT qb.*, j.title AS job_title FROM question_banks qb
       LEFT JOIN jobs j ON j.id = qb.job_id
       WHERE qb.id = $1 AND qb.company_id = $2`,
      [req.params.bankId, req.user!.companyId]
    );
    if (!bankRows.length) { res.status(404).json({ error: "Not found" }); return; }

    const { rows: items } = await db.query(
      `SELECT * FROM question_bank_items
       WHERE bank_id = $1 ORDER BY created_at ASC`,
      [req.params.bankId]
    );
    res.json({ ...bankRows[0], questions: items });
  } catch (err) {
    logger.error("Get question bank error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /question-banks/:bankId — update bank metadata ──
questionBanksRouter.put("/:bankId", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    const { name, description, jobId } = req.body;
    const { rows } = await db.query(
      `UPDATE question_banks
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           job_id = $3,
           updated_at = NOW()
       WHERE id = $4 AND company_id = $5
       RETURNING *`,
      [name?.trim() || null, description || null, jobId || null, req.params.bankId, req.user!.companyId]
    );
    if (!rows.length) { res.status(404).json({ error: "Not found" }); return; }
    res.json(rows[0]);
  } catch (err) {
    logger.error("Update question bank error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── DELETE /question-banks/:bankId — soft delete ──
questionBanksRouter.delete("/:bankId", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    await db.query(
      `UPDATE question_banks SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [req.params.bankId, req.user!.companyId]
    );
    res.json({ ok: true });
  } catch (err) {
    logger.error("Delete question bank error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// Questions within a bank
// ──────────────────────────────────────────────────────────────────────────────

// ── POST /question-banks/:bankId/questions ──
questionBanksRouter.post("/:bankId/questions", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    const {
      question_text, category = "technical", difficulty = "medium",
      expected_answer, follow_up, time_limit_s = 120, score_weight = 1.0, tags = [],
    } = req.body;

    if (!question_text?.trim()) {
      res.status(400).json({ error: "question_text is required" });
      return;
    }

    // Verify bank belongs to company
    const { rows: bankCheck } = await db.query(
      `SELECT id FROM question_banks WHERE id = $1 AND company_id = $2 AND is_active = TRUE`,
      [req.params.bankId, req.user!.companyId]
    );
    if (!bankCheck.length) { res.status(404).json({ error: "Bank not found" }); return; }

    const { rows } = await db.query(
      `INSERT INTO question_bank_items
         (bank_id, question_text, category, difficulty, expected_answer, follow_up,
          time_limit_s, score_weight, tags, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [req.params.bankId, question_text.trim(), category, difficulty,
       expected_answer || null, follow_up || null,
       time_limit_s, score_weight, tags, req.user!.userId]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    logger.error("Add question error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /question-banks/:bankId/questions/:qId — update question ──
questionBanksRouter.put("/:bankId/questions/:qId", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    const {
      question_text, category, difficulty, expected_answer,
      follow_up, time_limit_s, score_weight, tags,
    } = req.body;

    const { rows } = await db.query(
      `UPDATE question_bank_items SET
         question_text   = COALESCE($1, question_text),
         category        = COALESCE($2, category),
         difficulty      = COALESCE($3, difficulty),
         expected_answer = COALESCE($4, expected_answer),
         follow_up       = COALESCE($5, follow_up),
         time_limit_s    = COALESCE($6, time_limit_s),
         score_weight    = COALESCE($7, score_weight),
         tags            = COALESCE($8, tags),
         updated_at      = NOW()
       WHERE id = $9 AND bank_id = $10
       RETURNING *`,
      [question_text?.trim() || null, category || null, difficulty || null,
       expected_answer || null, follow_up || null, time_limit_s || null,
       score_weight || null, tags || null, req.params.qId, req.params.bankId]
    );
    if (!rows.length) { res.status(404).json({ error: "Question not found" }); return; }
    res.json(rows[0]);
  } catch (err) {
    logger.error("Update question error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── DELETE /question-banks/:bankId/questions/:qId — soft delete ──
questionBanksRouter.delete("/:bankId/questions/:qId", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    await db.query(
      `UPDATE question_bank_items SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1 AND bank_id = $2`,
      [req.params.qId, req.params.bankId]
    );
    res.json({ ok: true });
  } catch (err) {
    logger.error("Delete question error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /question-banks/:bankId/questions/bulk — bulk import ──
questionBanksRouter.post("/:bankId/questions/bulk", WRITE, async (req: AuthRequest, res: Response) => {
  try {
    const { questions } = req.body as { questions: Array<{
      question_text: string; category?: string; difficulty?: string;
      expected_answer?: string; follow_up?: string;
      time_limit_s?: number; score_weight?: number; tags?: string[];
    }> };

    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: "questions array is required" });
      return;
    }

    const { rows: bankCheck } = await db.query(
      `SELECT id FROM question_banks WHERE id = $1 AND company_id = $2 AND is_active = TRUE`,
      [req.params.bankId, req.user!.companyId]
    );
    if (!bankCheck.length) { res.status(404).json({ error: "Bank not found" }); return; }

    const inserted = [];
    for (const q of questions) {
      if (!q.question_text?.trim()) continue;
      const { rows } = await db.query(
        `INSERT INTO question_bank_items
           (bank_id, question_text, category, difficulty, expected_answer, follow_up,
            time_limit_s, score_weight, tags, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [req.params.bankId, q.question_text.trim(),
         q.category || "technical", q.difficulty || "medium",
         q.expected_answer || null, q.follow_up || null,
         q.time_limit_s || 120, q.score_weight || 1.0,
         q.tags || [], req.user!.userId]
      );
      inserted.push(rows[0]);
    }
    res.status(201).json({ inserted: inserted.length, questions: inserted });
  } catch (err) {
    logger.error("Bulk import questions error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /question-banks/:bankId/questions/import — upload CSV or Excel ──
questionBanksRouter.post(
  "/:bankId/questions/import",
  WRITE,
  upload.single("file"),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded" });
        return;
      }

      // Verify bank belongs to company
      const { rows: bankCheck } = await db.query(
        `SELECT id FROM question_banks WHERE id = $1 AND company_id = $2 AND is_active = TRUE`,
        [req.params.bankId, req.user!.companyId]
      );
      if (!bankCheck.length) { res.status(404).json({ error: "Bank not found" }); return; }

      // Parse file into array of row objects
      let rawRows: Record<string, unknown>[] = [];
      const isCsv = req.file.originalname.toLowerCase().endsWith(".csv") ||
                    req.file.mimetype === "text/csv";

      if (isCsv) {
        rawRows = csvParse(req.file.buffer, {
          columns: true,           // first row = headers
          skip_empty_lines: true,
          trim: true,
          bom: true,
        }) as Record<string, unknown>[];
      } else {
        // Excel (.xlsx / .xls)
        const wb = XLSX.read(req.file.buffer, { type: "buffer" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
      }

      if (rawRows.length === 0) {
        res.status(400).json({ error: "File is empty or has no data rows" });
        return;
      }

      // Insert valid rows, collect errors
      const inserted: unknown[] = [];
      const skipped: { row: number; reason: string }[] = [];

      for (let i = 0; i < rawRows.length; i++) {
        const norm = normaliseRow(rawRows[i]);
        if (!norm.question_text) {
          skipped.push({ row: i + 2, reason: "Empty question_text" });
          continue;
        }

        const validCategories = ["technical","behavioral","situational","domain","culture_fit","other"];
        const validDifficulties = ["easy","medium","hard"];
        if (!validCategories.includes(norm.category))  norm.category   = "technical";
        if (!validDifficulties.includes(norm.difficulty)) norm.difficulty = "medium";

        try {
          const { rows } = await db.query(
            `INSERT INTO question_bank_items
               (bank_id, question_text, category, difficulty, expected_answer, follow_up,
                time_limit_s, score_weight, tags, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             RETURNING *`,
            [req.params.bankId, norm.question_text, norm.category, norm.difficulty,
             norm.expected_answer || null, norm.follow_up || null,
             norm.time_limit_s, norm.score_weight, norm.tags, req.user!.userId]
          );
          inserted.push(rows[0]);
        } catch (rowErr) {
          skipped.push({ row: i + 2, reason: "DB insert failed" });
          logger.warn("Row import failed", rowErr);
        }
      }

      res.status(201).json({
        inserted: inserted.length,
        skipped: skipped.length,
        skipped_details: skipped,
        questions: inserted,
      });
    } catch (err) {
      logger.error("File import questions error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
