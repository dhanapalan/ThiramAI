import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
  requireRole,
} from "../middleware/auth";

export const rolesRouter = Router();

rolesRouter.use(authenticate);

// ───────── GET /roles — list roles ─────────
rolesRouter.get(
  "/",
  requirePermission("manage_roles"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { scope } = req.query as Record<string, string>;
      let query = `
        SELECT r.id, r.name, r.display_name, r.scope, r.description, r.created_at,
               COUNT(rp.permission_id) AS permission_count
        FROM roles r
        LEFT JOIN role_permissions rp ON rp.role_id = r.id`;
      const params: any[] = [];

      if (scope) {
        query += ` WHERE r.scope = $1`;
        params.push(scope);
      }

      query += ` GROUP BY r.id ORDER BY r.scope, r.name`;

      const { rows } = await db.query(query, params);

      res.json(
        rows.map((r: any) => ({
          id: r.id,
          name: r.name,
          displayName: r.display_name,
          scope: r.scope,
          description: r.description,
          permissionCount: parseInt(r.permission_count),
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      logger.error("List roles error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /roles/permissions — list all available permissions ─────────
rolesRouter.get(
  "/permissions",
  requirePermission("manage_roles"),
  async (_req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT id, name, description FROM permissions ORDER BY name`
      );
      res.json(
        rows.map((p: any) => ({
          id: p.id,
          name: p.name,
          description: p.description,
        }))
      );
    } catch (err) {
      logger.error("List permissions error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /roles/:id — get role with permissions ─────────
rolesRouter.get(
  "/:id",
  requirePermission("manage_roles"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows: roleRows } = await db.query(
        `SELECT r.id, r.name, r.display_name, r.scope, r.description, r.created_at
         FROM roles r WHERE r.id = $1`,
        [req.params.id]
      );

      if (roleRows.length === 0) {
        res.status(404).json({ error: "Role not found" });
        return;
      }

      const { rows: permRows } = await db.query(
        `SELECT p.id, p.name, p.description
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         WHERE rp.role_id = $1
         ORDER BY p.name`,
        [req.params.id]
      );

      const role = roleRows[0];
      res.json({
        id: role.id,
        name: role.name,
        displayName: role.display_name,
        scope: role.scope,
        description: role.description,
        createdAt: role.created_at,
        permissions: permRows.map((p: any) => ({
          id: p.id,
          name: p.name,
          description: p.description,
        })),
      });
    } catch (err) {
      logger.error("Get role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /roles — create custom role ─────────
rolesRouter.post(
  "/",
  requireRole("admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, displayName, scope, description, permissions } = req.body;

      if (!name || !displayName || !scope) {
        res
          .status(400)
          .json({ error: "name, displayName, and scope are required" });
        return;
      }

      const validScopes = ["platform", "company", "global"];
      if (!validScopes.includes(scope)) {
        res
          .status(400)
          .json({ error: `scope must be one of: ${validScopes.join(", ")}` });
        return;
      }

      // Validate name format (lowercase alphanumeric + underscores)
      if (!/^[a-z][a-z0-9_]*$/.test(name)) {
        res.status(400).json({
          error: "name must be lowercase alphanumeric with underscores, starting with a letter",
        });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO roles (name, display_name, scope, description)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, display_name, scope, description, created_at`,
        [name, displayName, scope, description || null]
      );

      const role = rows[0];

      // Assign permissions if provided
      if (Array.isArray(permissions) && permissions.length > 0) {
        await db.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, p.id FROM permissions p WHERE p.name = ANY($2)
           ON CONFLICT DO NOTHING`,
          [role.id, permissions]
        );
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'create_role', 'roles', $2, $3, $4)`,
        [req.user!.userId, role.id, req.ip, JSON.stringify({ name, scope })]
      );

      res.status(201).json({
        id: role.id,
        name: role.name,
        displayName: role.display_name,
        scope: role.scope,
        description: role.description,
        createdAt: role.created_at,
        permissions: permissions || [],
      });
    } catch (err: any) {
      if (err.code === "23505") {
        res.status(409).json({ error: "Role name already exists" });
        return;
      }
      logger.error("Create role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /roles/:id — update role ─────────
rolesRouter.put(
  "/:id",
  requireRole("admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { displayName, description, permissions } = req.body;

      const { rows: existing } = await db.query(
        "SELECT id, name FROM roles WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Role not found" });
        return;
      }

      // Update role metadata
      const { rows } = await db.query(
        `UPDATE roles
         SET display_name = COALESCE($1, display_name),
             description  = COALESCE($2, description)
         WHERE id = $3
         RETURNING id, name, display_name, scope, description, created_at`,
        [displayName || null, description || null, req.params.id]
      );

      // Replace permissions if provided
      if (Array.isArray(permissions)) {
        await db.query(
          "DELETE FROM role_permissions WHERE role_id = $1",
          [req.params.id]
        );

        if (permissions.length > 0) {
          await db.query(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT $1, p.id FROM permissions p WHERE p.name = ANY($2)
             ON CONFLICT DO NOTHING`,
            [req.params.id, permissions]
          );
        }
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'update_role', 'roles', $2, $3, $4)`,
        [req.user!.userId, req.params.id, req.ip, JSON.stringify(req.body)]
      );

      const role = rows[0];
      res.json({
        id: role.id,
        name: role.name,
        displayName: role.display_name,
        scope: role.scope,
        description: role.description,
        createdAt: role.created_at,
        permissions: permissions ?? undefined,
      });
    } catch (err) {
      logger.error("Update role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// Built-in roles seeded by the platform — cannot be deleted via the API.
const BUILT_IN_ROLES = new Set([
  "admin", "support", "auditor",
  "cxo", "manager", "recruiter", "hr", "engineer",
  "candidate", "agency", "external_interviewer", "bgv_partner",
]);

// ───────── DELETE /roles/:id — delete a custom role ─────────
rolesRouter.delete(
  "/:id",
  requireRole("admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows: existing } = await db.query(
        "SELECT id, name FROM roles WHERE id = $1",
        [req.params.id]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "Role not found" });
        return;
      }

      const role = existing[0];
      if (BUILT_IN_ROLES.has(role.name)) {
        res.status(400).json({ error: "Built-in roles cannot be deleted" });
        return;
      }

      const { rows: inUse } = await db.query(
        "SELECT COUNT(*)::int AS count FROM user_roles WHERE role_id = $1",
        [req.params.id]
      );
      if (inUse[0].count > 0) {
        res.status(409).json({
          error: `Cannot delete role — still assigned to ${inUse[0].count} user(s)`,
        });
        return;
      }

      await db.query("DELETE FROM role_permissions WHERE role_id = $1", [req.params.id]);
      await db.query("DELETE FROM roles WHERE id = $1", [req.params.id]);

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'delete_role', 'roles', $2, $3, $4)`,
        [req.user!.userId, req.params.id, req.ip, JSON.stringify({ name: role.name })]
      );

      res.json({ message: "Role deleted" });
    } catch (err) {
      logger.error("Delete role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
