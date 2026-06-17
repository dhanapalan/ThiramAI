import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../db";
import { logger } from "../logger";
import { sendUserInvitationEmail } from "../mailer";
import {
  authenticate,
  AuthRequest,
  requirePermission,
} from "../middleware/auth";

const INVITE_EXPIRY_DAYS = 7;

export const invitationsRouter = Router();

// ───────── GET /invitations/verify/:token — public (no auth) ─────────
// Frontend calls this before showing the registration form.
invitationsRouter.get(
  "/verify/:token",
  async (req: Request, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT i.id, i.email, r.name AS role, r.display_name AS role_display,
                c.name AS company_name, c.slug AS company_slug,
                i.expires_at
         FROM user_invitations i
         JOIN roles r ON r.id = i.role_id
         JOIN companies c ON c.id = i.company_id
         WHERE i.token = $1 AND i.status = 'pending' AND i.expires_at > NOW()`,
        [req.params.token]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Invalid or expired invitation" });
        return;
      }

      res.json({
        email: rows[0].email,
        role: rows[0].role,
        roleDisplay: rows[0].role_display,
        companyName: rows[0].company_name,
        companySlug: rows[0].company_slug,
        expiresAt: rows[0].expires_at,
      });
    } catch (err) {
      logger.error("Verify invitation error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// All routes below require authentication
invitationsRouter.use(authenticate);

// ───────── POST /invitations — send an invitation ─────────
invitationsRouter.post(
  "/",
  requirePermission("invite_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { email, roleName, companyId } = req.body;

      if (!email || !roleName) {
        res.status(400).json({ error: "email and roleName are required" });
        return;
      }

      // Resolve company: admins must specify, others use their own
      const targetCompanyId = req.user!.roles.includes("admin")
        ? companyId || req.user!.companyId
        : req.user!.companyId;

      if (!targetCompanyId) {
        res.status(400).json({ error: "companyId is required" });
        return;
      }

      // Non-admins can only invite into their own company
      if (
        !req.user!.roles.includes("admin") &&
        targetCompanyId !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant invitation denied" });
        return;
      }

      // Verify company exists and is active
      const { rows: companyRows } = await db.query(
        "SELECT id, name FROM companies WHERE id = $1 AND is_active = TRUE",
        [targetCompanyId]
      );
      if (companyRows.length === 0) {
        res.status(404).json({ error: "Company not found or inactive" });
        return;
      }

      // Verify the target role exists and is a company-scoped role
      const { rows: roleRows } = await db.query(
        "SELECT id, name FROM roles WHERE name = $1 AND scope = 'company'",
        [roleName]
      );
      if (roleRows.length === 0) {
        res.status(400).json({ error: "Invalid company role" });
        return;
      }

      // Check if the user already exists in this company
      const { rows: existingUser } = await db.query(
        "SELECT id FROM users WHERE email = $1 AND company_id = $2",
        [email.toLowerCase().trim(), targetCompanyId]
      );
      if (existingUser.length > 0) {
        res.status(409).json({ error: "User already belongs to this company" });
        return;
      }

      // Check for pending invitation to same email + company
      const { rows: existingInvite } = await db.query(
        `SELECT id FROM user_invitations
         WHERE email = $1 AND company_id = $2 AND status = 'pending' AND expires_at > NOW()`,
        [email.toLowerCase().trim(), targetCompanyId]
      );
      if (existingInvite.length > 0) {
        res.status(409).json({ error: "Pending invitation already exists for this email" });
        return;
      }

      // Generate secure invitation token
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

      // Audit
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
      logger.error("Send invitation error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /invitations — list invitations for a company ─────────
invitationsRouter.get(
  "/",
  requirePermission("invite_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const companyId = req.user!.roles.includes("admin")
        ? (req.query.companyId as string) || req.user!.companyId
        : req.user!.companyId;

      if (!companyId) {
        res.status(400).json({ error: "companyId is required" });
        return;
      }

      const status = req.query.status as string | undefined;
      let query = `
        SELECT i.id, i.email, r.name AS role, i.status, i.expires_at, i.created_at,
               u.email AS invited_by_email
        FROM user_invitations i
        JOIN roles r ON r.id = i.role_id
        JOIN users u ON u.id = i.invited_by
        WHERE i.company_id = $1`;
      const params: any[] = [companyId];

      if (status) {
        query += ` AND i.status = $2`;
        params.push(status);
      }

      query += ` ORDER BY i.created_at DESC`;

      const { rows } = await db.query(query, params);

      res.json(
        rows.map((inv: any) => ({
          id: inv.id,
          email: inv.email,
          role: inv.role,
          status: inv.status,
          expiresAt: inv.expires_at,
          createdAt: inv.created_at,
          invitedBy: inv.invited_by_email,
        }))
      );
    } catch (err) {
      logger.error("List invitations error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── DELETE /invitations/:id — revoke a pending invitation ─────────
invitationsRouter.delete(
  "/:id",
  requirePermission("invite_user"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `UPDATE user_invitations
         SET status = 'revoked'
         WHERE id = $1 AND status = 'pending'
         RETURNING id, company_id`,
        [req.params.id]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Pending invitation not found" });
        return;
      }

      // Non-admins can only revoke invitations from their own company
      if (
        !req.user!.roles.includes("admin") &&
        rows[0].company_id !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address)
         VALUES ($1, 'revoke_invitation', 'user_invitations', $2, $3)`,
        [req.user!.userId, rows[0].id, req.ip]
      );

      res.json({ message: "Invitation revoked" });
    } catch (err) {
      logger.error("Revoke invitation error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
