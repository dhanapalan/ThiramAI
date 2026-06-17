/**
 * Admin Routes — Phase 12
 *
 * All routes require authenticate + requireRole("admin").
 *
 * GET  /admin/stats            — platform-wide KPIs + trend data
 * GET  /admin/companies        — list all companies with counts
 * GET  /admin/companies/:id    — company detail (team, jobs, recent apps)
 * PATCH /admin/companies/:id   — update company (name, status, plan)
 * GET  /admin/users            — paginated user list with filters
 * PATCH /admin/users/:id       — update user status / role
 * GET  /admin/audit            — paginated audit log with filters
 * GET  /admin/queue-health     — BullMQ queue job counts (all 3 queues)
 * GET  /admin/subscriptions        — per-company plan/billing overview
 * PATCH /admin/subscriptions/:id   — change a company's plan/status/billing cycle
 */

import { Router, Response } from "express";
import { Queue } from "bullmq";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { db } from "../db";
import { logger } from "../logger";
import { authenticate, AuthRequest, requireRole } from "../middleware/auth";

// ── Logo upload storage ───────────────────────────────────────────────────────
const LOGO_DIR = path.join(__dirname, "../../uploads/logos");
fs.mkdirSync(LOGO_DIR, { recursive: true });

const logoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, LOGO_DIR),
  filename: (_req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase() || ".png";
    const name = crypto.randomBytes(12).toString("hex");
    cb(null, `${name}${ext}`);
  },
});

const logoUpload = multer({
  storage: logoStorage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (_req, file, cb) => {
    if (!/^image\/(png|jpeg|jpg|gif|webp|svg\+xml)$/.test(file.mimetype)) {
      cb(new Error("Only image files are allowed"));
      return;
    }
    cb(null, true);
  },
});

export const adminRouter = Router();

// ── Guard: platform admin only ────────────────────────────────────────────────
adminRouter.use(authenticate, requireRole("admin"));

// ── Queue observers (read-only — no workers started here) ────────────────────
function redisConn() {
  const url = process.env.REDIS_URL || "redis://redis:6379";
  try {
    const u = new URL(url);
    return { host: u.hostname || "redis", port: parseInt(u.port || "6379", 10) };
  } catch {
    return { host: "redis", port: 6379 };
  }
}

const queueOpts = { connection: redisConn() };
const resumeQ = new Queue("resume-parse", queueOpts);
const emailQ  = new Queue("email",         queueOpts);
const evalQ   = new Queue("ai-eval",       queueOpts);

// ── GET /admin/stats ──────────────────────────────────────────────────────────
adminRouter.get("/stats", async (_req: AuthRequest, res: Response) => {
  try {
    const [overview, appsByStatus, candidateTrend, evalsByRec] = await Promise.all([
      // Platform overview counts
      db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM companies)                                                      AS total_companies,
          (SELECT COUNT(*)::int FROM companies WHERE onboarding_status IS NOT NULL)                  AS active_companies,
          (SELECT COUNT(*)::int FROM users)                                                          AS total_users,
          (SELECT COUNT(*)::int FROM users WHERE status = 'active')                                 AS active_users,
          (SELECT COUNT(*)::int FROM candidates)                                                     AS total_candidates,
          (SELECT COUNT(*)::int FROM jobs)                                                           AS total_jobs,
          (SELECT COUNT(*)::int FROM jobs WHERE status = 'open')                                    AS open_jobs,
          (SELECT COUNT(*)::int FROM applications)                                                   AS total_applications,
          (SELECT COUNT(*)::int FROM applications WHERE applied_at > NOW() - INTERVAL '30 days')    AS applications_30d,
          (SELECT COUNT(*)::int FROM interviews)                                                     AS total_interviews,
          (SELECT COUNT(*)::int FROM interviews WHERE status = 'completed')                         AS completed_interviews,
          (SELECT COUNT(*)::int FROM candidate_final_evaluations)                                    AS total_evaluations,
          (SELECT COUNT(*)::int FROM applications WHERE status = 'hired')                           AS total_hired
      `),

      // Applications by status
      db.query(`
        SELECT status, COUNT(*)::int AS count
        FROM applications
        GROUP BY status ORDER BY count DESC
      `),

      // New candidates per day — last 30 days
      db.query(`
        SELECT DATE(created_at) AS day, COUNT(*)::int AS count
        FROM candidates
        WHERE created_at > NOW() - INTERVAL '30 days'
        GROUP BY day ORDER BY day
      `),

      // Evaluations by recommendation (recruiter override takes precedence over the AI recommendation)
      db.query(`
        SELECT COALESCE(override_recommendation, recommendation) AS recommendation, COUNT(*)::int AS count
        FROM candidate_final_evaluations
        GROUP BY 1 ORDER BY count DESC
      `),
    ]);

    res.json({
      overview: overview.rows[0],
      applicationsByStatus: appsByStatus.rows,
      candidateTrend: candidateTrend.rows,
      evaluationsByRecommendation: evalsByRec.rows,
    });
  } catch (err) {
    logger.error("Admin stats error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /admin/companies ──────────────────────────────────────────────────────
adminRouter.get("/companies", async (req: AuthRequest, res: Response) => {
  try {
    const { status, plan, stream, q, page = "1", limit = "20" } = req.query as Record<string, string>;
    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const offset   = (pageNum - 1) * limitNum;

    const conditions: string[] = [];
    const params: unknown[]    = [];
    let idx = 1;

    if (status) {
      conditions.push(`COALESCE(c.subscription_status, CASE WHEN c.is_active THEN 'active' ELSE 'inactive' END) = $${idx++}`);
      params.push(status);
    }
    if (plan) {
      conditions.push(`c.subscription_plan = $${idx++}`);
      params.push(plan);
    }
    if (stream) {
      conditions.push(`c.streams @> $${idx++}::jsonb`);
      params.push(JSON.stringify([stream]));
    }
    if (q?.trim()) {
      conditions.push(`(c.name ILIKE $${idx} OR c.slug ILIKE $${idx} OR c.domain ILIKE $${idx})`);
      params.push(`%${q.trim()}%`);
      idx++;
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limitNum, offset);

    const { rows } = await db.query(
      `SELECT
         c.id,
         c.name,
         c.slug,
         c.domain,
         c.industry,
         c.logo_url,
         c.tagline,
         c.streams,
         COALESCE(c.subscription_status, CASE WHEN c.is_active THEN 'active' ELSE 'inactive' END) AS status,
         c.subscription_plan  AS plan,
         c.created_at,
         COUNT(DISTINCT u.id)::int                                           AS user_count,
         COUNT(DISTINCT j.id)::int                                           AS job_count,
         COUNT(DISTINCT j.id) FILTER (WHERE j.status = 'open')::int         AS active_job_count,
         COUNT(DISTINCT a.id)::int                                           AS application_count
       FROM companies c
       LEFT JOIN users        u ON u.company_id = c.id
       LEFT JOIN jobs         j ON j.company_id = c.id
       LEFT JOIN applications a ON a.job_id = j.id
       ${where}
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      params
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*)::int AS total FROM companies c ${where}`,
      params.slice(0, params.length - 2)
    );

    res.json({
      companies: rows,
      pagination: {
        page: pageNum, limit: limitNum,
        total: countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limitNum),
      },
    });
  } catch (err) {
    logger.error("Admin list companies error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /admin/companies/:id ──────────────────────────────────────────────────
adminRouter.get("/companies/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const [companyRes, membersRes, jobsRes] = await Promise.all([
      db.query(`SELECT * FROM companies WHERE id = $1`, [id]),
      db.query(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.status, u.created_at,
                ARRAY_AGG(r.name) AS roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.company_id = $1
         GROUP BY u.id ORDER BY u.created_at DESC LIMIT 50`,
        [id]
      ),
      db.query(
        `SELECT id, title, status, created_at,
                (SELECT COUNT(*) FROM applications WHERE job_id = jobs.id)::int AS applicant_count
         FROM jobs WHERE company_id = $1
         ORDER BY created_at DESC LIMIT 20`,
        [id]
      ),
    ]);

    if (!companyRes.rows[0]) {
      return res.status(404).json({ error: "Company not found" });
    }

    res.json({
      company: companyRes.rows[0],
      members: membersRes.rows,
      jobs: jobsRes.rows,
    });
  } catch (err) {
    logger.error("Admin get company error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /admin/companies/:id ────────────────────────────────────────────────
adminRouter.patch("/companies/:id", async (req: AuthRequest, res: Response) => {
  type Body = {
    // General
    name?: string; domain?: string; industry?: string; logo_url?: string;
    size?: string; country?: string;
    // About
    tagline?: string; description?: string; full_description?: string;
    // Streams
    streams?: string[]; stream_settings?: Record<string, unknown>;
    // Billing
    status?: string; plan?: string | null;
    billing_email?: string; billing_cycle?: string; billing_address?: string;
    subscription_starts_at?: string | null; subscription_ends_at?: string | null;
    trial_ends_at?: string | null; total_user_seats?: number;
  };

  try {
    const { id } = req.params;
    const body = req.body as Body;

    const sets: string[]  = ["updated_at = NOW()"];
    const vals: unknown[] = [];
    let idx = 1;

    const field = (col: string, val: unknown) => { sets.push(`${col} = $${idx++}`); vals.push(val); };

    if (body.name             !== undefined) field("name",                   body.name);
    if (body.domain           !== undefined) field("domain",                 body.domain);
    if (body.industry         !== undefined) field("industry",               body.industry);
    if (body.logo_url         !== undefined) field("logo_url",               body.logo_url);
    if (body.size             !== undefined) field("size",                   body.size);
    if (body.country          !== undefined) field("country",                body.country);
    if (body.tagline          !== undefined) field("tagline",                body.tagline);
    if (body.description      !== undefined) field("description",            body.description);
    if (body.full_description !== undefined) field("full_description",       body.full_description);
    if (body.streams          !== undefined) field("streams",                JSON.stringify(body.streams));
    if (body.stream_settings  !== undefined) field("stream_settings",        JSON.stringify(body.stream_settings));
    if (body.plan             !== undefined) field("subscription_plan",      body.plan);
    if (body.billing_email    !== undefined) field("billing_email",          body.billing_email);
    if (body.billing_cycle    !== undefined) field("billing_cycle",          body.billing_cycle);
    if (body.billing_address  !== undefined) field("billing_address",        body.billing_address);
    if (body.total_user_seats !== undefined) field("total_user_seats",       body.total_user_seats);
    if (body.subscription_starts_at !== undefined) field("subscription_starts_at", body.subscription_starts_at);
    if (body.subscription_ends_at   !== undefined) field("subscription_ends_at",   body.subscription_ends_at);
    if (body.trial_ends_at          !== undefined) field("trial_ends_at",           body.trial_ends_at);
    if (body.status !== undefined) {
      field("subscription_status", body.status);
      field("is_active",           body.status === "active" || body.status === "trial");
    }

    vals.push(id);
    const { rows } = await db.query(
      `UPDATE companies SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
      vals
    );

    if (!rows[0]) return res.status(404).json({ error: "Company not found" });
    logger.info(`Admin updated company ${id}`, { by: req.user?.userId });
    res.json(rows[0]);
  } catch (err) {
    logger.error("Admin update company error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /admin/companies/:id/logo ────────────────────────────────────────────
adminRouter.post(
  "/companies/:id/logo",
  logoUpload.single("logo"),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No image file provided" });
        return;
      }
      const logoUrl = `/uploads/logos/${req.file.filename}`;
      const { rows } = await db.query(
        "UPDATE companies SET logo_url = $1, updated_at = NOW() WHERE id = $2 RETURNING logo_url",
        [logoUrl, req.params.id]
      );
      if (!rows[0]) { res.status(404).json({ error: "Company not found" }); return; }
      logger.info(`Admin uploaded logo for company ${req.params.id}`);
      res.json({ logo_url: rows[0].logo_url });
    } catch (err) {
      logger.error("Logo upload error", err);
      res.status(500).json({ error: "Upload failed" });
    }
  }
);

// ── GET /admin/users ──────────────────────────────────────────────────────────
adminRouter.get("/users", async (req: AuthRequest, res: Response) => {
  try {
    const {
      q, companyId, role, status,
      page = "1", limit = "25",
    } = req.query as Record<string, string>;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const offset   = (pageNum - 1) * limitNum;

    const conditions: string[] = [];
    const params: unknown[]    = [];
    let idx = 1;

    if (q?.trim()) {
      conditions.push(`(u.email ILIKE $${idx} OR u.first_name ILIKE $${idx} OR u.last_name ILIKE $${idx})`);
      params.push(`%${q.trim()}%`);
      idx++;
    }
    if (companyId) { conditions.push(`u.company_id = $${idx++}`); params.push(companyId); }
    if (status)    { conditions.push(`u.status = $${idx++}`);     params.push(status);    }
    if (role) {
      conditions.push(`EXISTS (
        SELECT 1 FROM user_roles ur2 JOIN roles r2 ON r2.id = ur2.role_id
        WHERE ur2.user_id = u.id AND r2.name = $${idx++}
      )`);
      params.push(role);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limitNum, offset);

    const { rows } = await db.query(
      `SELECT
         u.id, u.email, u.first_name, u.last_name,
         u.status, u.created_at, u.last_login_at,
         c.name AS company_name,
         ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL) AS roles
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       ${where}
       GROUP BY u.id, c.name
       ORDER BY u.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      params
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(DISTINCT u.id)::int AS total FROM users u ${where}`,
      params.slice(0, params.length - 2)
    );

    res.json({
      users: rows.map((u: any) => ({
        id: u.id,
        email: u.email,
        firstName: u.first_name,
        lastName: u.last_name,
        status: u.status,
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
        companyName: u.company_name,
        roles: u.roles ?? [],
      })),
      pagination: {
        page: pageNum, limit: limitNum,
        total: countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limitNum),
      },
    });
  } catch (err) {
    logger.error("Admin list users error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /admin/users/:id ────────────────────────────────────────────────────
adminRouter.patch("/users/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, role } = req.body as { status?: string; role?: string };

    const allowedStatuses = ["active", "inactive", "suspended"];
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${allowedStatuses.join(", ")}` });
    }

    if (status) {
      await db.query(
        `UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2`,
        [status, id]
      );
    }

    if (role) {
      const { rows: roleRows } = await db.query(
        `SELECT id FROM roles WHERE name = $1`, [role]
      );
      if (!roleRows[0]) {
        return res.status(400).json({ error: `Role '${role}' not found` });
      }
      // Upsert role assignment (preserve company_id from existing)
      await db.query(
        `INSERT INTO user_roles (user_id, role_id, company_id)
         SELECT $1, $2, company_id FROM users WHERE id = $1
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [id, roleRows[0].id]
      );
    }

    logger.info(`Admin updated user ${id}`, { status, role, by: req.user?.userId });
    res.json({ updated: true });
  } catch (err) {
    logger.error("Admin update user error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /admin/audit ──────────────────────────────────────────────────────────
adminRouter.get("/audit", async (req: AuthRequest, res: Response) => {
  try {
    const {
      userId, action, resource,
      from, to,
      page = "1", limit = "50",
    } = req.query as Record<string, string>;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(200, Math.max(1, parseInt(limit)));
    const offset   = (pageNum - 1) * limitNum;

    const conditions: string[] = [];
    const params: unknown[]    = [];
    let idx = 1;

    if (userId)   { conditions.push(`a.user_id  = $${idx++}`);        params.push(userId);   }
    if (action)   { conditions.push(`a.action   ILIKE $${idx++}`);    params.push(`%${action}%`); }
    if (resource) { conditions.push(`a.resource ILIKE $${idx++}`);    params.push(`%${resource}%`); }
    if (from)     { conditions.push(`a.created_at >= $${idx++}`);     params.push(from);     }
    if (to)       { conditions.push(`a.created_at <= $${idx++}`);     params.push(to);       }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limitNum, offset);

    const { rows } = await db.query(
      `SELECT
         a.id, a.user_id, a.action, a.resource, a.resource_id,
         a.ip_address, a.user_agent, a.metadata, a.created_at,
         u.email AS user_email,
         u.first_name || ' ' || u.last_name AS user_name
       FROM audit_log a
       LEFT JOIN users u ON u.id = a.user_id
       ${where}
       ORDER BY a.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      params
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*)::int AS total FROM audit_log a ${where}`,
      params.slice(0, params.length - 2)
    );

    res.json({
      events: rows,
      pagination: {
        page: pageNum, limit: limitNum,
        total: countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limitNum),
      },
    });
  } catch (err) {
    logger.error("Admin audit log error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET  /admin/settings — return all settings (secrets masked) ───────────────
adminRouter.get("/settings", async (_req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(
      `SELECT key, value, category, is_secret, description, updated_at
       FROM platform_settings ORDER BY category, key`
    );
    // Mask secret values
    const safe = rows.map((r) => ({
      ...r,
      value: r.is_secret && r.value ? "••••••••" : r.value,
    }));
    res.json(safe);
  } catch (err) {
    logger.error("Admin get settings error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /admin/settings — bulk upsert, skip blanks for secrets ────────────────
// Body: { settings: { [key]: string } }
adminRouter.put("/settings", async (req: AuthRequest, res: Response) => {
  try {
    const { settings } = req.body as { settings?: Record<string, string> };
    if (!settings || typeof settings !== "object") {
      res.status(400).json({ error: "settings object is required" });
      return;
    }

    const entries = Object.entries(settings);
    if (entries.length === 0) {
      res.json({ updated: 0 });
      return;
    }

    let updated = 0;
    for (const [key, raw] of entries) {
      const value = typeof raw === "string" ? raw.trim() : "";

      // Check if this key is a secret and the submitted value is the mask — skip it
      if (value === "••••••••") continue;

      // Allow clearing non-secret fields with empty string; secrets require non-empty
      const { rows: meta } = await db.query(
        "SELECT is_secret FROM platform_settings WHERE key = $1",
        [key]
      );
      if (meta.length === 0) continue; // unknown key — ignore

      if (meta[0].is_secret && value === "") continue; // don't wipe a secret with blank

      await db.query(
        `UPDATE platform_settings SET value = $1, updated_at = NOW() WHERE key = $2`,
        [value || null, key]
      );
      updated++;
    }

    // Audit
    await db.query(
      `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
       VALUES ($1, 'update_platform_settings', 'platform_settings', NULL, $2, $3)`,
      [req.user!.userId, req.ip, JSON.stringify({ keys: Object.keys(settings) })]
    ).catch(() => {});

    res.json({ updated });
  } catch (err) {
    logger.error("Admin put settings error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /admin/settings/test-email — send a test email using current config ──
adminRouter.post("/settings/test-email", async (req: AuthRequest, res: Response) => {
  try {
    const { to } = req.body as { to?: string };
    if (!to) {
      res.status(400).json({ error: "to address is required" });
      return;
    }

    const { sendTestEmail } = await import("../mailer");
    await sendTestEmail(to);
    res.json({ message: `Test email sent to ${to}` });
  } catch (err) {
    logger.error("Test email error", err);
    res.status(500).json({ error: String(err) });
  }
});

// ── GET /admin/queue-health ───────────────────────────────────────────────────
adminRouter.get("/queue-health", async (_req: AuthRequest, res: Response) => {
  try {
    const [resumeCounts, emailCounts, evalCounts] = await Promise.all([
      resumeQ.getJobCounts("waiting", "active", "completed", "failed", "delayed"),
      emailQ.getJobCounts( "waiting", "active", "completed", "failed", "delayed"),
      evalQ.getJobCounts(  "waiting", "active", "completed", "failed", "delayed"),
    ]);

    res.json({
      queues: [
        { name: "resume-parse", ...resumeCounts },
        { name: "email",        ...emailCounts  },
        { name: "ai-eval",      ...evalCounts   },
      ],
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    logger.error("Admin queue health error", err);
    res.status(500).json({ error: "Could not fetch queue stats" });
  }
});

// ── Job Prompt Categories ─────────────────────────────────────────────────────

// GET /admin/job-categories — list all (admin)
adminRouter.get("/job-categories", async (_req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, slug, icon, prompts, is_active, sort_order, updated_at
       FROM job_prompt_categories
       ORDER BY sort_order, name`
    );
    res.json(rows);
  } catch (err) {
    logger.error("List job categories error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /admin/job-categories — create
adminRouter.post("/job-categories", async (req: AuthRequest, res: Response) => {
  try {
    const { name, slug, icon, prompts, is_active, sort_order } = req.body as {
      name: string; slug: string; icon?: string;
      prompts?: string[]; is_active?: boolean; sort_order?: number;
    };
    if (!name || !slug) {
      res.status(400).json({ error: "name and slug are required" });
      return;
    }
    const { rows } = await db.query(
      `INSERT INTO job_prompt_categories (name, slug, icon, prompts, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [name, slug, icon ?? "💼", JSON.stringify(prompts ?? []), is_active ?? true, sort_order ?? 0]
    );
    res.status(201).json(rows[0]);
  } catch (err: any) {
    if (err.code === "23505") {
      res.status(409).json({ error: "A category with this slug already exists" });
      return;
    }
    logger.error("Create job category error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// PUT /admin/job-categories/:id — update
adminRouter.put("/job-categories/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { name, slug, icon, prompts, is_active, sort_order } = req.body as {
      name?: string; slug?: string; icon?: string;
      prompts?: string[]; is_active?: boolean; sort_order?: number;
    };
    const sets: string[] = ["updated_at = NOW()"];
    const vals: unknown[] = [];
    let idx = 1;
    if (name      !== undefined) { sets.push(`name       = $${idx++}`); vals.push(name); }
    if (slug      !== undefined) { sets.push(`slug       = $${idx++}`); vals.push(slug); }
    if (icon      !== undefined) { sets.push(`icon       = $${idx++}`); vals.push(icon); }
    if (prompts   !== undefined) { sets.push(`prompts    = $${idx++}`); vals.push(JSON.stringify(prompts)); }
    if (is_active !== undefined) { sets.push(`is_active  = $${idx++}`); vals.push(is_active); }
    if (sort_order !== undefined){ sets.push(`sort_order = $${idx++}`); vals.push(sort_order); }
    vals.push(req.params.id);
    const { rows } = await db.query(
      `UPDATE job_prompt_categories SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
      vals
    );
    if (!rows[0]) { res.status(404).json({ error: "Category not found" }); return; }
    res.json(rows[0]);
  } catch (err) {
    logger.error("Update job category error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /admin/job-categories/:id — delete
adminRouter.delete("/job-categories/:id", async (req: AuthRequest, res: Response) => {
  try {
    const { rowCount } = await db.query(
      `DELETE FROM job_prompt_categories WHERE id = $1`, [req.params.id]
    );
    if (!rowCount) { res.status(404).json({ error: "Category not found" }); return; }
    res.json({ message: "Category deleted" });
  } catch (err) {
    logger.error("Delete job category error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /admin/subscriptions — per-company plan/billing overview ─────────────
adminRouter.get("/subscriptions", async (req: AuthRequest, res: Response) => {
  try {
    const { status, plan, q, page = "1", limit = "20" } = req.query as Record<string, string>;
    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const offset   = (pageNum - 1) * limitNum;

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (status) {
      conditions.push(`cs.status = $${idx++}`);
      params.push(status);
    }
    if (plan) {
      conditions.push(`sp.name = $${idx++}`);
      params.push(plan);
    }
    if (q?.trim()) {
      conditions.push(`(c.name ILIKE $${idx} OR c.slug ILIKE $${idx})`);
      params.push(`%${q.trim()}%`);
      idx++;
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(limitNum, offset);

    const { rows } = await db.query(
      `SELECT
         c.id   AS company_id,
         c.name AS company_name,
         c.slug AS company_slug,
         cs.id                   AS subscription_id,
         sp.name                 AS plan,
         sp.display_name         AS plan_display_name,
         sp.price_monthly,
         sp.price_yearly,
         sp.max_active_jobs,
         sp.max_users,
         sp.max_ai_calls_month,
         sp.max_bgv_month,
         cs.status,
         cs.billing_cycle,
         cs.current_period_start,
         cs.current_period_end,
         cs.trial_end,
         cs.cancel_at_period_end,
         cs.stripe_customer_id,
         cs.created_at           AS subscription_created_at,
         cs.updated_at           AS subscription_updated_at,
         COUNT(DISTINCT u.id) FILTER (WHERE u.status = 'active')::int AS active_user_count,
         COUNT(DISTINCT j.id) FILTER (WHERE j.status = 'open')::int   AS active_job_count
       FROM companies c
       LEFT JOIN company_subscriptions cs ON cs.company_id = c.id
       LEFT JOIN subscription_plans    sp ON sp.id = cs.plan_id
       LEFT JOIN users u ON u.company_id = c.id
       LEFT JOIN jobs  j ON j.company_id = c.id
       ${where}
       GROUP BY c.id, cs.id, sp.id
       ORDER BY c.name ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      params
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM companies c
       LEFT JOIN company_subscriptions cs ON cs.company_id = c.id
       LEFT JOIN subscription_plans    sp ON sp.id = cs.plan_id
       ${where}`,
      params.slice(0, params.length - 2)
    );

    res.json({
      companies: rows,
      pagination: {
        page: pageNum, limit: limitNum,
        total: countRows[0].total,
        totalPages: Math.ceil(countRows[0].total / limitNum),
      },
    });
  } catch (err) {
    logger.error("Admin list subscriptions error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /admin/subscriptions/:companyId — change a company's plan/status ───
adminRouter.patch("/subscriptions/:companyId", async (req: AuthRequest, res: Response) => {
  type Body = {
    plan?: string;          // subscription_plans.name (free | starter | pro | enterprise)
    status?: string;        // active | trialing | past_due | canceled | unpaid | paused
    billingCycle?: string;  // monthly | yearly
  };

  try {
    const { companyId } = req.params;
    const { plan, status, billingCycle } = req.body as Body;

    const { rows: companyRows } = await db.query(`SELECT id FROM companies WHERE id = $1`, [companyId]);
    if (!companyRows[0]) {
      res.status(404).json({ error: "Company not found" });
      return;
    }

    let planId: string | undefined;
    if (plan !== undefined) {
      const { rows: planRows } = await db.query(
        `SELECT id FROM subscription_plans WHERE name = $1`, [plan]
      );
      if (!planRows[0]) {
        res.status(400).json({ error: `Unknown plan: ${plan}` });
        return;
      }
      planId = planRows[0].id;
    }

    if (status !== undefined) {
      const validStatuses = ["active", "trialing", "past_due", "canceled", "unpaid", "paused"];
      if (!validStatuses.includes(status)) {
        res.status(400).json({ error: `status must be one of: ${validStatuses.join(", ")}` });
        return;
      }
    }
    if (billingCycle !== undefined && !["monthly", "yearly"].includes(billingCycle)) {
      res.status(400).json({ error: "billingCycle must be 'monthly' or 'yearly'" });
      return;
    }

    // Ensure a subscription row exists (default to free plan if creating fresh)
    await db.query(
      `INSERT INTO company_subscriptions (company_id, plan_id, status)
       SELECT $1, COALESCE($2::uuid, (SELECT id FROM subscription_plans WHERE name = 'free')), 'active'
       ON CONFLICT (company_id) DO NOTHING`,
      [companyId, planId ?? null]
    );

    const sets: string[] = ["updated_at = NOW()"];
    const vals: unknown[] = [];
    let idx = 1;
    if (planId       !== undefined) { sets.push(`plan_id       = $${idx++}`); vals.push(planId); }
    if (status       !== undefined) { sets.push(`status        = $${idx++}`); vals.push(status); }
    if (billingCycle !== undefined) { sets.push(`billing_cycle = $${idx++}`); vals.push(billingCycle); }
    vals.push(companyId);

    const { rows } = await db.query(
      `UPDATE company_subscriptions SET ${sets.join(", ")}
       WHERE company_id = $${idx}
       RETURNING *`,
      vals
    );

    await db.query(
      `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
       VALUES ($1, 'update_company_subscription', 'company_subscriptions', $2, $3, $4)`,
      [req.user!.userId, companyId, req.ip, JSON.stringify(req.body)]
    );

    logger.info(`Admin updated subscription for company ${companyId}`, { by: req.user?.userId });
    res.json(rows[0]);
  } catch (err) {
    logger.error("Admin update subscription error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
