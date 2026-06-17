/**
 * BGV (Background Verification) Routes
 *
 * Recruiter / HR (manage_bgv):
 *   POST   /                       — create request
 *   GET    /                       — list all company requests
 *   GET    /:id                    — detail
 *   PATCH  /:id/assign             — assign to bgv_partner user
 *   PATCH  /:id/initiate           — send to vendor API
 *   GET    /candidates/:candidateId — all requests for a candidate
 *
 * BGV Partner (view_bgv_requests / submit_bgv_report):
 *   GET    /                       — lists only their assigned requests
 *   PATCH  /:id/status             — update status + notes
 *   POST   /:id/report             — submit report URL
 *
 * Vendor webhook (public — HMAC-SHA256 verified):
 *   POST   /webhook/:vendorKey
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "../db";
import { logger } from "../logger";
import { authenticate, type AuthRequest, requireAnyPermission, requirePermission } from "../middleware/auth";

const router = Router();

// ─── Config ───────────────────────────────────────────────────────────────────
const BGV_VENDOR_URL     = process.env.BGV_VENDOR_URL     || "";
const BGV_VENDOR_API_KEY = process.env.BGV_VENDOR_API_KEY || "";
const BGV_WEBHOOK_SECRET = process.env.BGV_WEBHOOK_SECRET || "";
const NOTIFICATION_URL   = process.env.NOTIFICATION_SERVICE_URL || "http://notification-service:4007";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function mapVendorStatus(vs: string): string {
  const map: Record<string, string> = {
    pending: "pending", processing: "in_progress", consider: "completed",
    clear: "completed", suspended: "failed", dispute: "in_progress",
    in_progress: "in_progress", complete: "completed",
    completed: "completed", failed: "failed", error: "failed",
  };
  return map[vs.toLowerCase()] ?? "in_progress";
}

function notifyRecruiter(opts: {
  to: string; candidateName: string; jobTitle: string;
  status: string; reportUrl?: string;
}) {
  const label = opts.status.replace("_", " ");
  fetch(`${NOTIFICATION_URL}/internal/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      to: opts.to,
      subject: `BGV ${label}: ${opts.candidateName}`,
      html: `<h3>Background Verification Update</h3>
             <p><strong>${opts.candidateName}</strong>${opts.jobTitle ? ` (${opts.jobTitle})` : ""} is now <strong>${label}</strong>.</p>
             ${opts.reportUrl ? `<p><a href="${opts.reportUrl}">View Report</a></p>` : ""}`,
    }),
  }).catch((e: Error) => logger.warn("BGV notification failed", { error: e.message }));
}

// ─── Middleware: capture raw body for HMAC ────────────────────────────────────
function captureRawBody(req: Request & { rawBody?: Buffer }, _res: Response, next: NextFunction) {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    req.rawBody = Buffer.concat(chunks);
    try { req.body = JSON.parse(req.rawBody.toString()); } catch { req.body = {}; }
    next();
  });
}

// ─── Public webhook (no JWT) ──────────────────────────────────────────────────
router.post("/webhook/:vendorKey", captureRawBody, async (req: Request & { rawBody?: Buffer }, res: Response) => {
  try {
    if (BGV_WEBHOOK_SECRET) {
      const sig = req.headers["x-bgv-signature"] as string | undefined;
      if (!sig || !req.rawBody) return res.status(401).json({ error: "Missing signature" });

      const expected = `sha256=${createHmac("sha256", BGV_WEBHOOK_SECRET).update(req.rawBody).digest("hex")}`;
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Invalid signature" });
      }
    }

    const { vendor_ref, status, report_url, notes, metadata } = req.body as {
      vendor_ref?: string; status?: string;
      report_url?: string; notes?: string; metadata?: Record<string, unknown>;
    };
    if (!vendor_ref || !status) return res.status(400).json({ error: "vendor_ref and status required" });

    const dbStatus = mapVendorStatus(status);

    const { rows } = await db.query(
      `UPDATE bgv_requests
       SET status       = $1::bgv_status,
           report_url   = COALESCE($2, report_url),
           notes        = COALESCE($3, notes),
           metadata     = COALESCE($4::jsonb, metadata),
           completed_at = CASE WHEN $1 IN ('completed','failed') THEN NOW() ELSE completed_at END,
           updated_at   = NOW()
       WHERE vendor_ref = $5
       RETURNING id,
         (SELECT email FROM users        WHERE id = bgv_requests.requested_by)            AS requested_by_email,
         (SELECT first_name || ' ' || last_name FROM candidates WHERE id = bgv_requests.candidate_id) AS candidate_name,
         (SELECT title FROM jobs         WHERE id = bgv_requests.job_id)                  AS job_title`,
      [dbStatus, report_url ?? null, notes ?? null, metadata ? JSON.stringify(metadata) : null, vendor_ref]
    );

    if (!rows[0]) return res.status(404).json({ error: "BGV request not found for vendor_ref" });

    if (rows[0].requested_by_email && ["completed", "failed"].includes(dbStatus)) {
      notifyRecruiter({
        to: rows[0].requested_by_email, candidateName: rows[0].candidate_name,
        jobTitle: rows[0].job_title, status: dbStatus, reportUrl: report_url,
      });
    }

    return res.json({ received: true });
  } catch (err: unknown) {
    logger.error("BGV webhook error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// ─── All routes below require JWT ─────────────────────────────────────────────
router.use(authenticate);

// POST / — create BGV request
router.post("/", requirePermission("manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { candidateId, jobId, type = "identity", assignedTo, notes } = req.body as {
      candidateId?: string; jobId?: string; type?: string;
      assignedTo?: string; notes?: string;
    };
    if (!candidateId) return res.status(400).json({ error: "candidateId is required" });

    const { rows } = await db.query(
      `INSERT INTO bgv_requests
         (candidate_id, job_id, company_id, type, assigned_to, notes, requested_by)
       VALUES ($1,$2,$3,$4::bgv_type,$5,$6,$7)
       RETURNING *`,
      [candidateId, jobId ?? null, req.user!.companyId, type,
       assignedTo ?? null, notes ?? null, req.user!.userId]
    );
    return res.status(201).json(rows[0]);
  } catch (err: unknown) {
    logger.error("Create BGV error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// GET / — list
router.get("/", requireAnyPermission("view_bgv_requests", "manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { status, type, candidateId, page = "1", limit = "25" } = req.query as Record<string, string>;
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    const isPartnerOnly = !req.user!.permissions?.includes("manage_bgv");
    if (isPartnerOnly) {
      conditions.push(`b.assigned_to = $${idx++}`);
      params.push(req.user!.userId);
    } else {
      conditions.push(`b.company_id = $${idx++}`);
      params.push(req.user!.companyId);
    }

    if (status)      { conditions.push(`b.status = $${idx++}::bgv_status`); params.push(status); }
    if (type)        { conditions.push(`b.type = $${idx++}::bgv_type`);     params.push(type); }
    if (candidateId) { conditions.push(`b.candidate_id = $${idx++}`);        params.push(candidateId); }

    const where  = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const offset = (parseInt(page) - 1) * parseInt(limit);

    const { rows } = await db.query(
      `SELECT b.*,
              c.first_name || ' ' || c.last_name AS candidate_name, c.email AS candidate_email,
              j.title AS job_title,
              u.email AS assigned_to_email, u.first_name || ' ' || u.last_name AS assigned_to_name
       FROM bgv_requests b
       LEFT JOIN candidates c ON c.id = b.candidate_id
       LEFT JOIN jobs       j ON j.id = b.job_id
       LEFT JOIN users      u ON u.id = b.assigned_to
       ${where}
       ORDER BY b.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, parseInt(limit), offset]
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) FROM bgv_requests b ${where}`, params
    );

    return res.json({ requests: rows, total: parseInt((countRows[0] as { count: string }).count), page: parseInt(page), limit: parseInt(limit) });
  } catch (err: unknown) {
    logger.error("List BGV error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// GET /candidates/:candidateId — all requests for a candidate
router.get("/candidates/:candidateId", requirePermission("manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(
      `SELECT b.*, j.title AS job_title, u.email AS assigned_to_email
       FROM bgv_requests b
       LEFT JOIN jobs  j ON j.id = b.job_id
       LEFT JOIN users u ON u.id = b.assigned_to
       WHERE b.candidate_id = $1 ORDER BY b.created_at DESC`,
      [req.params.candidateId]
    );
    return res.json(rows);
  } catch (err: unknown) {
    logger.error("Candidate BGV list error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// GET /:id — detail
router.get("/:id", requireAnyPermission("view_bgv_requests", "manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await db.query(
      `SELECT b.*,
              c.first_name || ' ' || c.last_name AS candidate_name, c.email AS candidate_email,
              j.title AS job_title,
              u.email AS assigned_to_email,  u.first_name || ' ' || u.last_name AS assigned_to_name,
              r.email AS requested_by_email, r.first_name || ' ' || r.last_name AS requested_by_name
       FROM bgv_requests b
       LEFT JOIN candidates c ON c.id = b.candidate_id
       LEFT JOIN jobs       j ON j.id = b.job_id
       LEFT JOIN users      u ON u.id = b.assigned_to
       LEFT JOIN users      r ON r.id = b.requested_by
       WHERE b.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "BGV request not found" });
    return res.json(rows[0]);
  } catch (err: unknown) {
    logger.error("Get BGV error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// PATCH /:id/assign
router.patch("/:id/assign", requirePermission("manage_bgv"), async (_req: AuthRequest, res: Response) => {
  const req = _req as AuthRequest & { body: { assignedTo?: string } };
  try {
    const { assignedTo } = req.body;
    if (!assignedTo) return res.status(400).json({ error: "assignedTo is required" });

    const { rows } = await db.query(
      `UPDATE bgv_requests SET assigned_to = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [assignedTo, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "BGV request not found" });
    return res.json(rows[0]);
  } catch (err: unknown) {
    logger.error("Assign BGV error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// PATCH /:id/initiate — send to vendor
router.patch("/:id/initiate", requirePermission("manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { vendorName = "internal" } = req.body as { vendorName?: string };

    const { rows: existing } = await db.query(
      `SELECT b.*, c.first_name, c.last_name, c.email AS candidate_email, j.title AS job_title
       FROM bgv_requests b
       JOIN candidates c ON c.id = b.candidate_id
       LEFT JOIN jobs  j ON j.id = b.job_id
       WHERE b.id = $1`,
      [req.params.id]
    );
    if (!existing[0]) return res.status(404).json({ error: "BGV request not found" });
    const bgv = existing[0] as Record<string, unknown>;

    let vendorRef: string | null = null;
    if (BGV_VENDOR_URL && BGV_VENDOR_API_KEY) {
      try {
        const vRes = await fetch(`${BGV_VENDOR_URL}/invitations`, {
          method: "POST",
          headers: { Authorization: `Bearer ${BGV_VENDOR_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            candidate_email: bgv.candidate_email,
            candidate_first_name: bgv.first_name,
            candidate_last_name:  bgv.last_name,
            package: bgv.type, external_id: bgv.id,
          }),
        });
        if (vRes.ok) { const p = await vRes.json() as { id?: string }; vendorRef = p.id ?? null; }
      } catch (e: unknown) {
        logger.warn("Vendor API call failed", { error: e instanceof Error ? e.message : e });
      }
    }

    const { rows } = await db.query(
      `UPDATE bgv_requests
       SET status = 'in_progress', vendor_name = $1, vendor_ref = $2,
           initiated_at = NOW(), updated_at = NOW()
       WHERE id = $3 AND status = 'pending'
       RETURNING *`,
      [vendorName, vendorRef, req.params.id]
    );
    if (!rows[0]) return res.status(400).json({ error: "Request not found or already initiated" });
    return res.json(rows[0]);
  } catch (err: unknown) {
    logger.error("Initiate BGV error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// PATCH /:id/status — BGV partner updates status
router.patch("/:id/status", requireAnyPermission("submit_bgv_report", "manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { status, notes } = req.body as { status?: string; notes?: string };
    if (!status) return res.status(400).json({ error: "status is required" });
    if (!["pending", "in_progress", "completed", "failed"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const { rows } = await db.query(
      `UPDATE bgv_requests
       SET status = $1::bgv_status, notes = COALESCE($2, notes),
           completed_at = CASE WHEN $1 IN ('completed','failed') THEN NOW() ELSE completed_at END,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *,
         (SELECT email FROM users WHERE id = bgv_requests.requested_by)  AS requested_by_email,
         (SELECT first_name || ' ' || last_name FROM candidates WHERE id = bgv_requests.candidate_id) AS candidate_name,
         (SELECT title FROM jobs WHERE id = bgv_requests.job_id)         AS job_title`,
      [status, notes ?? null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "BGV request not found" });

    const row = rows[0] as Record<string, string>;
    if (["completed", "failed"].includes(status) && row.requested_by_email) {
      notifyRecruiter({ to: row.requested_by_email, candidateName: row.candidate_name,
        jobTitle: row.job_title, status, reportUrl: row.report_url });
    }
    return res.json(rows[0]);
  } catch (err: unknown) {
    logger.error("Update BGV status error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

// POST /:id/report — submit report URL → auto-completes
router.post("/:id/report", requireAnyPermission("submit_bgv_report", "manage_bgv"), async (req: AuthRequest, res: Response) => {
  try {
    const { reportUrl, notes } = req.body as { reportUrl?: string; notes?: string };
    if (!reportUrl) return res.status(400).json({ error: "reportUrl is required" });

    const { rows } = await db.query(
      `UPDATE bgv_requests
       SET report_url = $1, notes = COALESCE($2, notes),
           status = 'completed', completed_at = NOW(), updated_at = NOW()
       WHERE id = $3
       RETURNING *,
         (SELECT email FROM users WHERE id = bgv_requests.requested_by)  AS requested_by_email,
         (SELECT first_name || ' ' || last_name FROM candidates WHERE id = bgv_requests.candidate_id) AS candidate_name,
         (SELECT title FROM jobs WHERE id = bgv_requests.job_id)         AS job_title`,
      [reportUrl, notes ?? null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "BGV request not found" });

    const row = rows[0] as Record<string, string>;
    if (row.requested_by_email) {
      notifyRecruiter({ to: row.requested_by_email, candidateName: row.candidate_name,
        jobTitle: row.job_title, status: "completed", reportUrl });
    }
    return res.json(rows[0]);
  } catch (err: unknown) {
    logger.error("Submit BGV report error", { error: err instanceof Error ? err.message : err });
    return res.status(500).json({ error: "Internal server error" });
  }
});

export { router as bgvRouter };
