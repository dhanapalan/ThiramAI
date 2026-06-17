import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
  requireAnyPermission,
} from "../middleware/auth";

export const jobsRouter = Router();

jobsRouter.use(authenticate);

// ───────── GET /jobs — list jobs (company-scoped or all for admin) ─────────
jobsRouter.get(
  "/",
  requireAnyPermission("view_jobs", "create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { status, page = "1", limit = "20" } = req.query as Record<string, string>;
      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
      const offset = (pageNum - 1) * limitNum;

      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;

      // Non-admins see only their company's jobs
      if (!req.user!.roles.includes("admin") && req.user!.companyId) {
        conditions.push(`j.company_id = $${idx++}`);
        params.push(req.user!.companyId);
      }

      if (status) {
        conditions.push(`j.status = $${idx++}`);
        params.push(status);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const countResult = await db.query(
        `SELECT COUNT(*) FROM jobs j ${where}`,
        params
      );

      params.push(limitNum);
      params.push(offset);

      const { rows } = await db.query(
        `SELECT j.id, j.title, j.department, j.location, j.employment_type,
                j.status, j.published_at, j.created_at,
                c.name AS company_name,
                (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicants
         FROM jobs j
         LEFT JOIN companies c ON c.id = j.company_id
         ${where}
         ORDER BY j.created_at DESC
         LIMIT $${idx++} OFFSET $${idx++}`,
        params
      );

      res.json(
        rows.map((j: any) => ({
          id: j.id,
          title: j.title,
          department: j.department,
          location: j.location,
          employmentType: j.employment_type,
          status: j.status,
          publishedAt: j.published_at,
          createdAt: j.created_at,
          companyName: j.company_name,
          applicants: parseInt(j.applicants),
        }))
      );
    } catch (err) {
      logger.error("List jobs error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /jobs/assigned — agency: list jobs assigned to me ─────────
jobsRouter.get(
  "/assigned",
  requirePermission("view_assigned_jobs"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT j.id, j.title, j.location, j.status,
                c.name AS company,
                (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS openings,
                aja.assigned_at
         FROM agency_job_assignments aja
         JOIN jobs j ON j.id = aja.job_id
         LEFT JOIN companies c ON c.id = j.company_id
         WHERE aja.agency_user_id = $1
         ORDER BY aja.assigned_at DESC`,
        [req.user!.userId]
      );

      res.json(
        rows.map((j: any) => ({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          status: j.status,
          openings: parseInt(j.openings),
          assignedAt: j.assigned_at,
        }))
      );
    } catch (err) {
      logger.error("List assigned jobs error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /jobs — create a job ─────────
jobsRouter.post(
  "/",
  requirePermission("create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { title, description, department, location, employmentType, salaryMin, salaryMax } = req.body;

      if (!title) {
        res.status(400).json({ error: "title is required" });
        return;
      }

      const companyId = req.user!.companyId;
      if (!companyId) {
        res.status(400).json({ error: "No company associated with user" });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO jobs (company_id, title, description, department, location, employment_type, salary_min, salary_max, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [companyId, title, description || null, department || null, location || null, employmentType || null, salaryMin || null, salaryMax || null, req.user!.userId]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'create_job', 'jobs', $2, $3)`,
        [req.user!.userId, rows[0].id, req.ip]
      );

      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Create job error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /jobs/from-jd — save an AI-generated JD as a new job ─────────
jobsRouter.post(
  "/from-jd",
  requirePermission("create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        title, summary, responsibilities, requiredSkills, niceToHaveSkills,
        salaryBand, kpis, qualifications, employmentType, location, department
      } = req.body;

      if (!title) {
        res.status(400).json({ error: "title is required" });
        return;
      }

      const companyId = req.user!.companyId;
      if (!companyId) {
        res.status(400).json({ error: "No company associated with user" });
        return;
      }

      // Build full description from JD sections
      const descParts: string[] = [];
      if (summary) descParts.push(`## About the Role\n${summary}`);
      if (responsibilities?.length) {
        descParts.push(`## Responsibilities\n${responsibilities.map((r: string) => `- ${r}`).join("\n")}`);
      }
      if (qualifications?.length) {
        descParts.push(`## Qualifications\n${qualifications.map((q: string) => `- ${q}`).join("\n")}`);
      }
      if (niceToHaveSkills?.length) {
        descParts.push(`## Nice to Have\n${niceToHaveSkills.map((s: string) => `- ${s}`).join("\n")}`);
      }
      if (kpis?.length) {
        descParts.push(`## Key Performance Indicators\n${kpis.map((k: string) => `- ${k}`).join("\n")}`);
      }
      if (salaryBand && (salaryBand.min || salaryBand.max)) {
        const currency = salaryBand.currency || "USD";
        descParts.push(`## Compensation\n${currency} ${salaryBand.min?.toLocaleString() ?? "—"} – ${salaryBand.max?.toLocaleString() ?? "—"}`);
      }

      const description = descParts.join("\n\n");
      const salaryMin = salaryBand?.min || null;
      const salaryMax = salaryBand?.max || null;

      const client = await db.connect();
      try {
        await client.query("BEGIN");

        const { rows } = await client.query(
          `INSERT INTO jobs (company_id, title, description, department, location, employment_type, salary_min, salary_max, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [companyId, title, description, department || null, location || null, employmentType || null, salaryMin, salaryMax, req.user!.userId]
        );

        const jobId = rows[0].id;

        // Insert skills (required + nice-to-have)
        const allSkills = [
          ...(requiredSkills || []),
          ...(niceToHaveSkills || []),
        ];
        for (const name of allSkills) {
          const trimmed = name.trim().toLowerCase();
          if (!trimmed) continue;
          const { rows: skillRows } = await client.query(
            `INSERT INTO skills (name) VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
             RETURNING id`,
            [trimmed]
          );
          await client.query(
            `INSERT INTO job_skills (job_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [jobId, skillRows[0].id]
          );
        }

        await client.query(
          `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
           VALUES ($1, 'create_job_from_jd', 'jobs', $2, $3)`,
          [req.user!.userId, jobId, req.ip]
        );

        await client.query("COMMIT");

        res.status(201).json({ ...rows[0], skills: allSkills });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    } catch (err) {
      logger.error("Create job from JD error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /jobs/:id — update job ─────────
jobsRouter.patch(
  "/:id",
  requirePermission("edit_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { title, description, department, location, status } = req.body;

      const { rows: existing } = await db.query(
        "SELECT id, company_id FROM jobs WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      // Tenant isolation
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        existing[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (title !== undefined) { setClauses.push(`title = $${idx++}`); params.push(title); }
      if (description !== undefined) { setClauses.push(`description = $${idx++}`); params.push(description); }
      if (department !== undefined) { setClauses.push(`department = $${idx++}`); params.push(department); }
      if (location !== undefined) { setClauses.push(`location = $${idx++}`); params.push(location); }
      if (status !== undefined) {
        setClauses.push(`status = $${idx++}`);
        params.push(status);
        if (status === "open") {
          setClauses.push(`published_at = COALESCE(published_at, NOW())`);
        }
      }

      params.push(req.params.id);

      const { rows } = await db.query(
        `UPDATE jobs SET ${setClauses.join(", ")} WHERE id = $${idx} RETURNING *`,
        params
      );

      res.json(rows[0]);
    } catch (err) {
      logger.error("Update job error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── DELETE /jobs/:id — delete (close) a job ─────────
jobsRouter.delete(
  "/:id",
  requirePermission("delete_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows: existing } = await db.query(
        "SELECT id, company_id FROM jobs WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        existing[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      await db.query("DELETE FROM jobs WHERE id = $1", [req.params.id]);

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'delete_job', 'jobs', $2, $3)`,
        [req.user!.userId, req.params.id, req.ip]
      );

      res.json({ message: "Job deleted" });
    } catch (err) {
      logger.error("Delete job error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /jobs/:id — single job detail with skills ─────────
jobsRouter.get(
  "/:id",
  requireAnyPermission("view_jobs", "create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT j.*, c.name AS company_name
         FROM jobs j
         LEFT JOIN companies c ON c.id = j.company_id
         WHERE j.id = $1`,
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      const job = rows[0];

      // Tenant isolation
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        job.company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      // Fetch skills
      const { rows: skills } = await db.query(
        `SELECT s.id, s.name
         FROM job_skills js
         JOIN skills s ON s.id = js.skill_id
         WHERE js.job_id = $1`,
        [job.id]
      );

      res.json({ ...job, skills });
    } catch (err) {
      logger.error("Get job error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /jobs/:id/skills — set skills for a job ─────────
jobsRouter.put(
  "/:id/skills",
  requirePermission("edit_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { skills } = req.body as { skills: string[] };
      if (!Array.isArray(skills)) {
        res.status(400).json({ error: "skills must be an array of skill names" });
        return;
      }

      const { rows: existing } = await db.query(
        "SELECT id, company_id FROM jobs WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        existing[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const client = await db.connect();
      try {
        await client.query("BEGIN");

        // Upsert skills
        const skillIds: string[] = [];
        for (const name of skills) {
          const trimmed = name.trim().toLowerCase();
          if (!trimmed) continue;
          const { rows } = await client.query(
            `INSERT INTO skills (name) VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
             RETURNING id`,
            [trimmed]
          );
          skillIds.push(rows[0].id);
        }

        // Replace job_skills
        await client.query("DELETE FROM job_skills WHERE job_id = $1", [req.params.id]);
        for (const sid of skillIds) {
          await client.query(
            "INSERT INTO job_skills (job_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [req.params.id, sid]
          );
        }

        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }

      // Return updated skills
      const { rows: updated } = await db.query(
        `SELECT s.id, s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = $1`,
        [req.params.id]
      );
      res.json({ jobId: req.params.id, skills: updated });
    } catch (err) {
      logger.error("Set job skills error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /jobs/:id/versions — version history ─────────
jobsRouter.get(
  "/:id/versions",
  requireAnyPermission("view_jobs", "edit_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT jv.*, u.email AS changed_by_email
         FROM job_versions jv
         LEFT JOIN users u ON u.id = jv.changed_by
         WHERE jv.job_id = $1
         ORDER BY jv.version DESC`,
        [req.params.id]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get job versions error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /jobs/:id/status-history — status change log ─────────
jobsRouter.get(
  "/:id/status-history",
  requireAnyPermission("view_jobs", "edit_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT jsh.*, u.email AS changed_by_email
         FROM job_status_history jsh
         LEFT JOIN users u ON u.id = jsh.changed_by
         WHERE jsh.job_id = $1
         ORDER BY jsh.created_at DESC`,
        [req.params.id]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get job status history error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /jobs/:id/publish — shortcut to publish a job ─────────
jobsRouter.post(
  "/:id/publish",
  requirePermission("publish_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows: existing } = await db.query(
        "SELECT id, company_id, status FROM jobs WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        existing[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const { rows } = await db.query(
        `UPDATE jobs
         SET status = 'open', published_at = COALESCE(published_at, NOW()), updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [req.params.id]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'publish_job', 'jobs', $2, $3)`,
        [req.user!.userId, req.params.id, req.ip]
      );

      res.json(rows[0]);
    } catch (err) {
      logger.error("Publish job error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// INTERVIEW STAGE CONFIG  (GET/PUT /jobs/:id/stage-config)
// ─────────────────────────────────────────────────────────────────────────────

// ───────── GET /jobs/:id/stage-config ─────────
jobsRouter.get(
  "/:id/stage-config",
  requireAnyPermission("view_jobs", "create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT isc.*, ct.title AS coding_test_title
         FROM interview_stage_configs isc
         LEFT JOIN coding_tests ct ON ct.id = isc.coding_test_id
         WHERE isc.job_id = $1 AND isc.is_active = TRUE
         ORDER BY isc.stage_order ASC`,
        [req.params.id]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get stage config error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /jobs/:id/stage-config — replace all stages for a job ─────────
jobsRouter.put(
  "/:id/stage-config",
  requirePermission("create_job"),
  async (req: AuthRequest, res: Response) => {
    type StageInput = {
      stage_order: number; stage_name: string; stage_type: string;
      weightage?: number; pass_threshold?: number; dimension_weights?: object;
      max_attempts?: number; reschedule_window_hours?: number; duration_mins?: number;
      auto_advance?: boolean; requires_approval?: boolean; instructions?: string;
      coding_test_id?: string;
    };

    const stages: StageInput[] = req.body.stages;
    if (!Array.isArray(stages) || stages.length === 0) {
      res.status(400).json({ error: "stages array is required" });
      return;
    }

    // Validate weightages sum to 100
    const totalWeight = stages.reduce((s, st) => s + (st.weightage ?? 100), 0);
    if (Math.abs(totalWeight - 100) > 0.01) {
      res.status(400).json({ error: `Stage weightages must sum to 100 (got ${totalWeight})` });
      return;
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Soft-delete existing stages
      await client.query(
        "UPDATE interview_stage_configs SET is_active = FALSE WHERE job_id = $1",
        [req.params.id]
      );

      const inserted = [];
      for (const s of stages) {
        if (!s.stage_name || !s.stage_order) {
          await client.query("ROLLBACK");
          res.status(400).json({ error: "Each stage requires stage_name and stage_order" });
          return;
        }
        const { rows } = await client.query(
          `INSERT INTO interview_stage_configs
             (job_id, stage_order, stage_name, stage_type, weightage, pass_threshold,
              dimension_weights, max_attempts, reschedule_window_hours, duration_mins,
              auto_advance, requires_approval, instructions, coding_test_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           ON CONFLICT (job_id, stage_order)
           DO UPDATE SET
             stage_name = EXCLUDED.stage_name, stage_type = EXCLUDED.stage_type,
             weightage = EXCLUDED.weightage, pass_threshold = EXCLUDED.pass_threshold,
             dimension_weights = EXCLUDED.dimension_weights, max_attempts = EXCLUDED.max_attempts,
             reschedule_window_hours = EXCLUDED.reschedule_window_hours,
             duration_mins = EXCLUDED.duration_mins, auto_advance = EXCLUDED.auto_advance,
             requires_approval = EXCLUDED.requires_approval, instructions = EXCLUDED.instructions,
             coding_test_id = EXCLUDED.coding_test_id, is_active = TRUE, updated_at = NOW()
           RETURNING *`,
          [
            req.params.id, s.stage_order, s.stage_name, s.stage_type ?? "ai_interview",
            s.weightage ?? 100, s.pass_threshold ?? 60,
            JSON.stringify(s.dimension_weights ?? { technical: 40, communication: 30, confidence: 30 }),
            s.max_attempts ?? 2, s.reschedule_window_hours ?? 24, s.duration_mins ?? 30,
            s.auto_advance ?? false, s.requires_approval ?? true,
            s.instructions ?? null, s.coding_test_id ?? null, req.user!.userId,
          ]
        );
        inserted.push(rows[0]);
      }

      await client.query("COMMIT");
      res.json(inserted);
    } catch (err) {
      await client.query("ROLLBACK");
      logger.error("Put stage config error", err);
      res.status(500).json({ error: "Internal server error" });
    } finally {
      client.release();
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// SCORING NORMALIZATION RULES  (GET/PUT /jobs/:id/scoring-rules)
// ─────────────────────────────────────────────────────────────────────────────

// ───────── GET /jobs/:id/scoring-rules ─────────
jobsRouter.get(
  "/:id/scoring-rules",
  requireAnyPermission("view_jobs", "create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT snr.*, isc.stage_name
         FROM scoring_normalization_rules snr
         LEFT JOIN interview_stage_configs isc ON isc.id = snr.stage_config_id
         WHERE snr.job_id = $1
         ORDER BY isc.stage_order ASC NULLS LAST`,
        [req.params.id]
      );
      res.json(rows);
    } catch (err) {
      logger.error("Get scoring rules error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /jobs/:id/scoring-rules ─────────
jobsRouter.put(
  "/:id/scoring-rules",
  requirePermission("create_job"),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        stage_config_id, raw_min, raw_max, normalized_min, normalized_max,
        confidence_low_bound, confidence_high_bound, max_score_variance,
        dimension_weights, ground_truth_anchors, prompt_constraints,
      } = req.body;

      const { rows } = await db.query(
        `INSERT INTO scoring_normalization_rules
           (job_id, stage_config_id, raw_min, raw_max, normalized_min, normalized_max,
            confidence_low_bound, confidence_high_bound, max_score_variance,
            dimension_weights, ground_truth_anchors, prompt_constraints, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (job_id, stage_config_id) DO UPDATE SET
           raw_min = EXCLUDED.raw_min, raw_max = EXCLUDED.raw_max,
           normalized_min = EXCLUDED.normalized_min, normalized_max = EXCLUDED.normalized_max,
           confidence_low_bound = EXCLUDED.confidence_low_bound,
           confidence_high_bound = EXCLUDED.confidence_high_bound,
           max_score_variance = EXCLUDED.max_score_variance,
           dimension_weights = EXCLUDED.dimension_weights,
           ground_truth_anchors = EXCLUDED.ground_truth_anchors,
           prompt_constraints = EXCLUDED.prompt_constraints,
           updated_at = NOW()
         RETURNING *`,
        [
          req.params.id, stage_config_id ?? null,
          raw_min ?? 0, raw_max ?? 100, normalized_min ?? 0, normalized_max ?? 100,
          confidence_low_bound ?? 30, confidence_high_bound ?? 90,
          max_score_variance ?? 15.0,
          dimension_weights ? JSON.stringify(dimension_weights) : null,
          JSON.stringify(ground_truth_anchors ?? []),
          JSON.stringify(prompt_constraints ?? {}),
          req.user!.userId,
        ]
      );
      res.json(rows[0]);
    } catch (err) {
      logger.error("Put scoring rules error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
