import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
} from "../middleware/auth";

export const auditRouter = Router();

auditRouter.use(authenticate);

// ───────── GET /audit — list audit log entries ─────────
auditRouter.get(
  "/",
  requirePermission("view_audit_log"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { page = "1", limit = "50", action, resource } = req.query as Record<string, string>;
      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(200, Math.max(1, parseInt(limit)));
      const offset = (pageNum - 1) * limitNum;

      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;

      if (action) {
        conditions.push(`al.action = $${idx++}`);
        params.push(action);
      }
      if (resource) {
        conditions.push(`al.resource = $${idx++}`);
        params.push(resource);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      params.push(limitNum);
      params.push(offset);

      const { rows } = await db.query(
        `SELECT al.id, al.user_id, al.action, al.resource, al.resource_id,
                al.ip_address, al.metadata, al.created_at,
                COALESCE(u.first_name || ' ' || u.last_name, u.email) AS user_name
         FROM audit_log al
         LEFT JOIN users u ON u.id = al.user_id
         ${where}
         ORDER BY al.created_at DESC
         LIMIT $${idx++} OFFSET $${idx++}`,
        params
      );

      res.json(
        rows.map((e: any) => ({
          id: e.id,
          userId: e.user_id,
          userName: e.user_name,
          action: e.action,
          resource: e.resource,
          resourceId: e.resource_id,
          detail: e.metadata ? JSON.stringify(e.metadata) : null,
          ipAddress: e.ip_address,
          createdAt: e.created_at,
        }))
      );
    } catch (err) {
      logger.error("List audit log error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
