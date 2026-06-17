import { Router, Response } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "../db";
import { logger } from "../logger";
import { sendUserInvitationEmail } from "../mailer";
import {
  authenticate,
  AuthRequest,
  requireRole,
  requirePermission,
  requireSelfOr,
  requireCompanyAccess,
} from "../middleware/auth";

const SALT_ROUNDS = 12;
const INVITE_EXPIRY_DAYS = 7;
export const usersRouter = Router();

// All routes require authentication
usersRouter.use(authenticate);

// ───────── GET /users — list users (admin or company-scoped) ─────────
usersRouter.get(
  "/",
  requirePermission("view_users"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { companyId, role, page = "1", limit = "20" } = req.query as Record<string, string>;
      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
      const offset = (pageNum - 1) * limitNum;

      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;

      // Non-admins can only see users in their own company
      if (!req.user!.roles.includes("admin")) {
        if (!req.user!.companyId) {
          // Candidates can only see themselves
          res.json({ users: [], total: 0 });
          return;
        }
        conditions.push(`u.company_id = $${idx++}`);
        params.push(req.user!.companyId);
      } else if (companyId) {
        conditions.push(`u.company_id = $${idx++}`);
        params.push(companyId);
      }

      if (role) {
        conditions.push(`EXISTS (
          SELECT 1 FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = u.id AND r.name = $${idx++}
        )`);
        params.push(role);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const countResult = await db.query(
        `SELECT COUNT(*) FROM users u ${where}`,
        params
      );

      params.push(limitNum);
      params.push(offset);

      const { rows } = await db.query(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
                u.company_id, u.status, u.email_verified, u.created_at,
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

      res.json({
        users: rows.map((u: any) => ({
          id: u.id,
          email: u.email,
          firstName: u.first_name,
          lastName: u.last_name,
          phone: u.phone,
          companyId: u.company_id,
          companyName: u.company_name,
          status: u.status,
          emailVerified: u.email_verified,
          createdAt: u.created_at,
          roles: u.roles || [],
        })),
        total: parseInt(countResult.rows[0].count),
        page: pageNum,
        limit: limitNum,
      });
    } catch (err) {
      logger.error("List users error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /users/:id — get single user ─────────
usersRouter.get(
  "/:id",
  requireSelfOr("view_users"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
                u.avatar_url, u.company_id, u.status, u.email_verified,
                u.last_login_at, u.created_at,
                c.name AS company_name,
                ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL) AS roles
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.id = $1
         GROUP BY u.id, c.name`,
        [req.params.id]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      // Tenant isolation: non-admins can't view users outside their company
      const user = rows[0];
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        user.company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      res.json({
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        avatarUrl: user.avatar_url,
        companyId: user.company_id,
        companyName: user.company_name,
        status: user.status,
        emailVerified: user.email_verified,
        lastLoginAt: user.last_login_at,
        createdAt: user.created_at,
        roles: user.roles || [],
      });
    } catch (err) {
      logger.error("Get user error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /users/:id — update user ─────────
usersRouter.patch(
  "/:id",
  requireSelfOr("edit_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const { firstName, lastName, phone, status } = req.body;

      // Ensure user exists and check tenant access
      const { rows: existing } = await db.query(
        "SELECT id, company_id FROM users WHERE id = $1",
        [targetId]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "User not found" });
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

      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (firstName !== undefined) {
        setClauses.push(`first_name = $${idx++}`);
        params.push(firstName);
      }
      if (lastName !== undefined) {
        setClauses.push(`last_name = $${idx++}`);
        params.push(lastName);
      }
      if (phone !== undefined) {
        setClauses.push(`phone = $${idx++}`);
        params.push(phone);
      }
      if (status !== undefined) {
        const validStatuses = ['active', 'inactive', 'suspended', 'pending'];
        if (!validStatuses.includes(status)) {
          res.status(400).json({ error: `status must be one of: ${validStatuses.join(', ')}` });
          return;
        }
        setClauses.push(`status = $${idx++}`);
        params.push(status);
      }

      params.push(targetId);

      const { rows } = await db.query(
        `UPDATE users SET ${setClauses.join(", ")} WHERE id = $${idx}
         RETURNING id, email, first_name, last_name, phone, status, updated_at`,
        params
      );

      // Audit
      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'update_user', 'users', $2, $3, $4)`,
        [req.user!.userId, targetId, req.ip, JSON.stringify(req.body)]
      );

      res.json(rows[0]);
    } catch (err) {
      logger.error("Update user error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /users/:id/roles — assign role ─────────
usersRouter.post(
  "/:id/roles",
  requireRole("admin", "manager"),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const { roleName, companyId } = req.body;

      if (!roleName) {
        res.status(400).json({ error: "roleName is required" });
        return;
      }

      // Verify user exists
      const { rows: userRows } = await db.query(
        "SELECT id, company_id FROM users WHERE id = $1",
        [targetId]
      );
      if (userRows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      // Non-admins can only assign within their company
      if (!req.user!.roles.includes("admin")) {
        if (
          req.user!.companyId &&
          userRows[0].company_id !== req.user!.companyId
        ) {
          res.status(403).json({ error: "Cross-tenant access denied" });
          return;
        }
        // Non-admins can't assign admin role
        if (roleName === "admin") {
          res.status(403).json({ error: "Cannot assign admin role" });
          return;
        }
      }

      // Verify role exists
      const { rows: roleRows } = await db.query(
        "SELECT id FROM roles WHERE name = $1",
        [roleName]
      );
      if (roleRows.length === 0) {
        res.status(400).json({ error: `Role '${roleName}' not found` });
        return;
      }

      await db.query(
        `INSERT INTO user_roles (user_id, role_id, company_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, role_id, company_id) DO NOTHING`,
        [targetId, roleRows[0].id, companyId || userRows[0].company_id || null]
      );

      // Audit
      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'assign_role', 'user_roles', $2, $3, $4)`,
        [req.user!.userId, targetId, req.ip, JSON.stringify({ roleName, companyId })]
      );

      res.json({ message: `Role '${roleName}' assigned to user ${targetId}` });
    } catch (err) {
      logger.error("Assign role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── DELETE /users/:id/roles/:roleName — revoke role ─────────
usersRouter.delete(
  "/:id/roles/:roleName",
  requireRole("admin", "manager"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id: targetId, roleName } = req.params;

      await db.query(
        `DELETE FROM user_roles
         WHERE user_id = $1
           AND role_id = (SELECT id FROM roles WHERE name = $2)`,
        [targetId, roleName]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'revoke_role', 'user_roles', $2, $3, $4)`,
        [req.user!.userId, targetId, req.ip, JSON.stringify({ roleName })]
      );

      res.json({ message: `Role '${roleName}' revoked from user ${targetId}` });
    } catch (err) {
      logger.error("Revoke role error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /users/:id — full update user ─────────
usersRouter.put(
  "/:id",
  requireSelfOr("edit_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const { firstName, lastName, phone, status } = req.body;

      const { rows: existing } = await db.query(
        "SELECT id, company_id FROM users WHERE id = $1",
        [targetId]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "User not found" });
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

      if (status !== undefined) {
        const validStatuses = ["active", "inactive", "suspended", "pending"];
        if (!validStatuses.includes(status)) {
          res
            .status(400)
            .json({ error: `status must be one of: ${validStatuses.join(", ")}` });
          return;
        }
      }

      const { rows } = await db.query(
        `UPDATE users
         SET first_name = $1, last_name = $2, phone = $3,
             status = COALESCE($4, status), updated_at = NOW()
         WHERE id = $5
         RETURNING id, email, first_name, last_name, phone, status, updated_at`,
        [firstName || null, lastName || null, phone || null, status || null, targetId]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'update_user', 'users', $2, $3, $4)`,
        [req.user!.userId, targetId, req.ip, JSON.stringify(req.body)]
      );

      res.json(rows[0]);
    } catch (err) {
      logger.error("Update user (PUT) error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── DELETE /users/:id — deactivate user ─────────
usersRouter.delete(
  "/:id",
  requirePermission("deactivate_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetId = req.params.id;

      // Prevent self-deletion
      if (targetId === req.user!.userId) {
        res.status(400).json({ error: "Cannot deactivate your own account" });
        return;
      }

      const { rows: existing } = await db.query(
        "SELECT id, company_id, status FROM users WHERE id = $1",
        [targetId]
      );
      if (existing.length === 0) {
        res.status(404).json({ error: "User not found" });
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

      // Soft-delete: set status to inactive, revoke refresh tokens
      await db.query(
        "UPDATE users SET status = 'inactive', updated_at = NOW() WHERE id = $1",
        [targetId]
      );
      await db.query(
        "UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1 AND revoked = FALSE",
        [targetId]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'deactivate_user', 'users', $2, $3)`,
        [req.user!.userId, targetId, req.ip]
      );

      res.json({ message: "User deactivated" });
    } catch (err) {
      logger.error("Deactivate user error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /users/create-direct — create user with password (no email needed) ─────────
usersRouter.post(
  "/create-direct",
  requirePermission("invite_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { email, password, firstName, lastName, phone, roleName, companyId } = req.body;

      if (!email || !password || !roleName) {
        res.status(400).json({ error: "email, password, and roleName are required" });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: "Password must be at least 8 characters" });
        return;
      }

      const targetCompanyId = req.user!.roles.includes("admin")
        ? companyId || req.user!.companyId
        : req.user!.companyId;

      if (!targetCompanyId) {
        res.status(400).json({ error: "companyId is required" });
        return;
      }

      // Non-admins can't create for other companies
      if (!req.user!.roles.includes("admin") && targetCompanyId !== req.user!.companyId) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      // Verify company is active
      const { rows: companyRows } = await db.query(
        "SELECT id, name FROM companies WHERE id = $1 AND is_active = TRUE",
        [targetCompanyId]
      );
      if (companyRows.length === 0) {
        res.status(404).json({ error: "Company not found or inactive" });
        return;
      }

      // Verify role is company-scoped
      const { rows: roleRows } = await db.query(
        "SELECT id FROM roles WHERE name = $1 AND scope = 'company'",
        [roleName]
      );
      if (roleRows.length === 0) {
        res.status(400).json({ error: `Invalid company role: ${roleName}` });
        return;
      }

      // Check duplicate email
      const { rows: existing } = await db.query(
        "SELECT id FROM users WHERE email = $1",
        [email.toLowerCase().trim()]
      );
      if (existing.length > 0) {
        res.status(409).json({ error: "A user with this email already exists" });
        return;
      }

      const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

      const { rows: newUser } = await db.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, company_id, status, email_verified)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', true)
         RETURNING id, email, first_name, last_name, status`,
        [email.toLowerCase().trim(), passwordHash, firstName || null, lastName || null, phone || null, targetCompanyId]
      );

      await db.query(
        `INSERT INTO user_roles (user_id, role_id, company_id)
         VALUES ($1, $2, $3)`,
        [newUser[0].id, roleRows[0].id, targetCompanyId]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'create_user_direct', 'users', $2, $3, $4)`,
        [req.user!.userId, newUser[0].id, req.ip, JSON.stringify({ email, roleName, companyId: targetCompanyId })]
      );

      res.status(201).json({
        id: newUser[0].id,
        email: newUser[0].email,
        firstName: newUser[0].first_name,
        lastName: newUser[0].last_name,
        status: newUser[0].status,
        role: roleName,
        companyId: targetCompanyId,
      });
    } catch (err) {
      logger.error("Create direct user error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /users/invite — invite user to a company ─────────
usersRouter.post(
  "/invite",
  requirePermission("invite_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { email, roleName, companyId } = req.body;

      if (!email || !roleName) {
        res.status(400).json({ error: "email and roleName are required" });
        return;
      }

      const targetCompanyId = req.user!.roles.includes("admin")
        ? companyId || req.user!.companyId
        : req.user!.companyId;

      if (!targetCompanyId) {
        res.status(400).json({ error: "companyId is required" });
        return;
      }

      if (
        !req.user!.roles.includes("admin") &&
        targetCompanyId !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant invitation denied" });
        return;
      }

      // Verify company is active
      const { rows: companyRows } = await db.query(
        "SELECT id, name FROM companies WHERE id = $1 AND is_active = TRUE",
        [targetCompanyId]
      );
      if (companyRows.length === 0) {
        res.status(404).json({ error: "Company not found or inactive" });
        return;
      }

      // Verify role exists and is company-scoped
      const { rows: roleRows } = await db.query(
        "SELECT id, name FROM roles WHERE name = $1 AND scope = 'company'",
        [roleName]
      );
      if (roleRows.length === 0) {
        res.status(400).json({ error: "Invalid company role" });
        return;
      }

      // Check for existing user
      const { rows: existingUser } = await db.query(
        "SELECT id FROM users WHERE email = $1 AND company_id = $2",
        [email.toLowerCase().trim(), targetCompanyId]
      );
      if (existingUser.length > 0) {
        res.status(409).json({ error: "User already belongs to this company" });
        return;
      }

      // Check for pending invitation
      const { rows: existingInvite } = await db.query(
        `SELECT id FROM user_invitations
         WHERE email = $1 AND company_id = $2 AND status = 'pending' AND expires_at > NOW()`,
        [email.toLowerCase().trim(), targetCompanyId]
      );
      if (existingInvite.length > 0) {
        res.status(409).json({ error: "Pending invitation already exists for this email" });
        return;
      }

      const token = crypto.randomBytes(32).toString("hex");

      const { rows } = await db.query(
        `INSERT INTO user_invitations (email, role_id, company_id, invited_by, token, expires_at)
         VALUES ($1, $2, $3, $4, $5, NOW() + ($6 * INTERVAL '1 day'))
         RETURNING id, email, status, expires_at, created_at`,
        [
          email.toLowerCase().trim(),
          roleRows[0].id,
          targetCompanyId,
          req.user!.userId,
          token,
          INVITE_EXPIRY_DAYS,
        ]
      );

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
         VALUES ($1, 'invite_user', 'user_invitations', $2, $3, $4)`,
        [
          req.user!.userId,
          rows[0].id,
          req.ip,
          JSON.stringify({ email: email.toLowerCase().trim(), role: roleName }),
        ]
      );

      await sendUserInvitationEmail({
        to: email.toLowerCase().trim(),
        companyName: companyRows[0].name,
        roleName,
        token,
        companyId: targetCompanyId,
      });
      logger.info(
        `Invitation sent by ${req.user!.userId}: ${email} as ${roleName} to company ${targetCompanyId}`
      );

      res.status(201).json({
        id: rows[0].id,
        email: rows[0].email,
        role: roleName,
        companyId: targetCompanyId,
        status: rows[0].status,
        expiresAt: rows[0].expires_at,
        createdAt: rows[0].created_at,
      });
    } catch (err) {
      logger.error("Invite user error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
