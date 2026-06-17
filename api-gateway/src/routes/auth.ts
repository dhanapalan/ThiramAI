import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requireRole,
  loadUserPermissions,
  signTokens,
  JWT_ISSUER,
  JWT_AUDIENCE_USER,
} from "../middleware/auth";
import {
  extractSecurityMeta,
  checkLoginAttempts,
  recordLoginAttempt,
  validatePassword,
  validateRefreshFingerprint,
} from "../middleware/security";
import jwt from "jsonwebtoken";
import { redis } from "../redis";

const JWT_SECRET = process.env.JWT_SECRET!;
const SALT_ROUNDS = 12;

export const authRouter = Router();

// ───────── POST /auth/register ─────────
// Restricted to platform admins. Company users must use /auth/accept-invite.
authRouter.post(
  "/register",
  authenticate,
  requireRole("admin"),
  async (req: AuthRequest, res: Response) => {
  try {
    const { email, password, firstName, lastName, phone, companyId } = req.body;

    if (!email || !password) {
      res.status(400).json({ error: "email and password are required" });
      return;
    }

    const pwError = validatePassword(password);
    if (pwError) {
      res.status(400).json({ error: pwError });
      return;
    }

    // Check duplicate
    const exists = await db.query("SELECT id FROM users WHERE email = $1", [
      email.toLowerCase().trim(),
    ]);
    if (exists.rows.length > 0) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, company_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, first_name, last_name, company_id, created_at`,
      [
        email.toLowerCase().trim(),
        passwordHash,
        firstName || null,
        lastName || null,
        phone || null,
        companyId || null,
      ]
    );

    const user = rows[0];

    // Assign default role based on whether a company was provided
    const roleName = companyId ? "recruiter" : "candidate";
    await db.query(
      `INSERT INTO user_roles (user_id, role_id, company_id)
       SELECT $1, r.id, $2
       FROM roles r WHERE r.name = $3`,
      [user.id, companyId || null, roleName]
    );

    // Build token
    const { roles, permissions } = await loadUserPermissions(user.id);
    const tokens = signTokens({
      userId: user.id,
      email: user.email,
      companyId: user.company_id,
      roles,
      permissions,
    });

    // Store refresh token hash with session meta
    const { ip, userAgent, fingerprint } = extractSecurityMeta(req);
    const tokenHash = crypto
      .createHash("sha256")
      .update(tokens.refreshToken)
      .digest("hex");
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent, device_fingerprint)
       VALUES ($1, $2, NOW() + INTERVAL '7 days', $3::inet, $4, $5)`,
      [user.id, tokenHash, ip, userAgent, fingerprint]
    );

    // Audit
    await db.query(
      `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, user_agent)
       VALUES ($1, 'register', 'users', $2, $3, $4)`,
      [user.id, user.id, ip, userAgent]
    );

    logger.info(`User registered: ${user.email} (${roleName})`);

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        companyId: user.company_id,
        roles,
        permissions,
      },
      ...tokens,
    });
  } catch (err) {
    logger.error("Register error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ───────── POST /auth/login ─────────
authRouter.post("/login", async (req: Request, res: Response) => {
  const { ip, userAgent, fingerprint } = extractSecurityMeta(req);
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({ error: "email and password are required" });
      return;
    }

    const normalEmail = email.toLowerCase().trim();

    // Brute-force check
    const { blocked } = await checkLoginAttempts(normalEmail, ip);
    if (blocked) {
      res.status(429).json({ error: "Too many failed attempts. Please try again later." });
      return;
    }

    const { rows } = await db.query(
      `SELECT u.id, u.email, u.password_hash, u.first_name, u.last_name, u.company_id, u.status,
              c.name AS company_name, c.logo_url AS company_logo_url, c.tagline AS company_tagline
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.email = $1`,
      [normalEmail]
    );

    if (rows.length === 0) {
      await recordLoginAttempt(normalEmail, ip, userAgent, false);
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const user = rows[0];

    if (user.status !== 'active') {
      await recordLoginAttempt(normalEmail, ip, userAgent, false);
      res.status(403).json({ error: "Account is not active" });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      await recordLoginAttempt(normalEmail, ip, userAgent, false);
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    // Success — record and clear
    await recordLoginAttempt(normalEmail, ip, userAgent, true);

    // Update last login
    await db.query("UPDATE users SET last_login_at = NOW() WHERE id = $1", [
      user.id,
    ]);

    const { roles, permissions } = await loadUserPermissions(user.id);
    const tokens = signTokens({
      userId: user.id,
      email: user.email,
      companyId: user.company_id,
      roles,
      permissions,
    });

    // Store refresh token hash with session meta
    const tokenHash = crypto
      .createHash("sha256")
      .update(tokens.refreshToken)
      .digest("hex");
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent, device_fingerprint)
       VALUES ($1, $2, NOW() + INTERVAL '7 days', $3::inet, $4, $5)`,
      [user.id, tokenHash, ip, userAgent, fingerprint]
    );

    // Audit
    await db.query(
      `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, user_agent)
       VALUES ($1, 'login', 'users', $2, $3, $4)`,
      [user.id, user.id, ip, userAgent]
    );

    res.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        companyId: user.company_id,
        companyName: user.company_name ?? null,
        companyLogoUrl: user.company_logo_url ?? null,
        companyTagline: user.company_tagline ?? null,
        roles,
        permissions,
      },
      ...tokens,
    });
  } catch (err) {
    logger.error("Login error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ───────── POST /auth/refresh ─────────
authRouter.post("/refresh", async (req: Request, res: Response) => {
  const { ip, userAgent, fingerprint } = extractSecurityMeta(req);
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      res.status(400).json({ error: "refreshToken is required" });
      return;
    }

    // Verify signature with issuer + audience
    let decoded: any;
    try {
      decoded = jwt.verify(refreshToken, JWT_SECRET, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE_USER,
      });
    } catch {
      res.status(401).json({ error: "Invalid refresh token" });
      return;
    }

    if (decoded.type !== "refresh") {
      res.status(401).json({ error: "Invalid token type" });
      return;
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    // Verify token exists, not revoked, not expired
    const { rows: tokenRows } = await db.query(
      `SELECT id, device_fingerprint FROM refresh_tokens
       WHERE token_hash = $1 AND user_id = $2 AND revoked = FALSE AND expires_at > NOW()`,
      [tokenHash, decoded.userId]
    );

    if (tokenRows.length === 0) {
      res.status(401).json({ error: "Refresh token revoked or expired" });
      return;
    }

    // Device fingerprint validation
    const fpValid = await validateRefreshFingerprint(
      tokenRows[0].id, "refresh_tokens", fingerprint
    );
    if (!fpValid) {
      // Revoke the suspicious token and log the incident
      await db.query("UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1", [tokenRows[0].id]);
      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, ip_address, user_agent, metadata)
         VALUES ($1, 'suspicious_refresh', 'refresh_tokens', $2, $3, $4)`,
        [decoded.userId, ip, userAgent, JSON.stringify({ reason: "fingerprint_mismatch" })]
      );
      res.status(401).json({ error: "Session security check failed" });
      return;
    }

    // Revoke old token (rotation)
    await db.query("UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1", [
      tokenRows[0].id,
    ]);

    // Load user
    const { rows: userRows } = await db.query(
      "SELECT id, email, company_id, status FROM users WHERE id = $1",
      [decoded.userId]
    );
    if (userRows.length === 0 || userRows[0].status !== 'active') {
      res.status(401).json({ error: "User not found or not active" });
      return;
    }
    const user = userRows[0];

    const { roles, permissions } = await loadUserPermissions(user.id);
    const tokens = signTokens({
      userId: user.id,
      email: user.email,
      companyId: user.company_id,
      roles,
      permissions,
    });

    // Store new refresh token with session meta
    const newHash = crypto
      .createHash("sha256")
      .update(tokens.refreshToken)
      .digest("hex");
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent, device_fingerprint)
       VALUES ($1, $2, NOW() + INTERVAL '7 days', $3::inet, $4, $5)`,
      [user.id, newHash, ip, userAgent, fingerprint]
    );

    res.json(tokens);
  } catch (err) {
    logger.error("Refresh error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ───────── POST /auth/logout ─────────
authRouter.post(
  "/logout",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    try {
      // Blacklist the current access token in Redis so it cannot be reused
      // before it naturally expires (15 min window).
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith("Bearer ")) {
        const rawToken = authHeader.slice(7);
        const decoded = jwt.decode(rawToken) as { jti?: string; exp?: number } | null;
        if (decoded?.jti && decoded?.exp) {
          const ttl = decoded.exp - Math.floor(Date.now() / 1000);
          if (ttl > 0) {
            await redis.setex(`token:blacklist:${decoded.jti}`, ttl, "1").catch(() => {});
          }
        }
      }

      // Revoke all refresh tokens for this user
      await db.query(
        "UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1 AND revoked = FALSE",
        [req.user!.userId]
      );

      const { ip, userAgent } = extractSecurityMeta(req);
      await db.query(
        `INSERT INTO audit_log (user_id, action, resource, ip_address, user_agent)
         VALUES ($1, 'logout', 'users', $2, $3)`,
        [req.user!.userId, ip, userAgent]
      );

      res.json({ message: "Logged out" });
    } catch (err) {
      logger.error("Logout error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /auth/me ─────────
authRouter.get(
  "/me",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
                u.avatar_url, u.company_id, u.status, u.email_verified,
                u.last_login_at, u.created_at,
                c.name AS company_name, c.slug AS company_slug,
                c.logo_url AS company_logo_url, c.tagline AS company_tagline
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         WHERE u.id = $1`,
        [req.user!.userId]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const user = rows[0];
      res.json({
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        avatarUrl: user.avatar_url,
        companyId: user.company_id,
        companyName: user.company_name,
        companySlug: user.company_slug,
        companyLogoUrl: user.company_logo_url,
        companyTagline: user.company_tagline,
        status: user.status,
        emailVerified: user.email_verified,
        lastLoginAt: user.last_login_at,
        createdAt: user.created_at,
        roles: req.user!.roles,
        permissions: req.user!.permissions,
      });
    } catch (err) {
      logger.error("Me error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /auth/accept-invite ─────────
// Invited user creates their account using the invitation token.
authRouter.post("/accept-invite", async (req: Request, res: Response) => {
  try {
    const { token, password, firstName, lastName, phone } = req.body;

    if (!token || !password) {
      res.status(400).json({ error: "token and password are required" });
      return;
    }

    const pwError = validatePassword(password);
    if (pwError) {
      res.status(400).json({ error: pwError });
      return;
    }

    // Look up pending, non-expired invitation
    const { rows: invRows } = await db.query(
      `SELECT i.id, i.email, i.role_id, i.company_id, r.name AS role_name
       FROM user_invitations i
       JOIN roles r ON r.id = i.role_id
       WHERE i.token = $1 AND i.status = 'pending' AND i.expires_at > NOW()`,
      [token]
    );

    if (invRows.length === 0) {
      res.status(400).json({ error: "Invalid or expired invitation" });
      return;
    }

    const invitation = invRows[0];

    // Ensure email isn't already registered
    const exists = await db.query("SELECT id FROM users WHERE email = $1", [
      invitation.email,
    ]);
    if (exists.rows.length > 0) {
      // Mark invitation accepted anyway — user already exists
      await db.query(
        "UPDATE user_invitations SET status = 'accepted' WHERE id = $1",
        [invitation.id]
      );
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    // Create user under the invited company
    const { rows: userRows } = await db.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, company_id, email_verified)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING id, email, first_name, last_name, company_id, created_at`,
      [
        invitation.email,
        passwordHash,
        firstName || null,
        lastName || null,
        phone || null,
        invitation.company_id,
      ]
    );

    const user = userRows[0];

    // Assign the invited role
    await db.query(
      `INSERT INTO user_roles (user_id, role_id, company_id)
       VALUES ($1, $2, $3)`,
      [user.id, invitation.role_id, invitation.company_id]
    );

    // Mark invitation as accepted
    await db.query(
      "UPDATE user_invitations SET status = 'accepted' WHERE id = $1",
      [invitation.id]
    );

    // Issue tokens
    const { roles, permissions } = await loadUserPermissions(user.id);
    const tokens = signTokens({
      userId: user.id,
      email: user.email,
      companyId: user.company_id,
      roles,
      permissions,
    });

    const tokenHash = crypto
      .createHash("sha256")
      .update(tokens.refreshToken)
      .digest("hex");
    const { ip: invIp, userAgent: invUa, fingerprint: invFp } = extractSecurityMeta(req);
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, ip_address, user_agent, device_fingerprint)
       VALUES ($1, $2, NOW() + INTERVAL '7 days', $3::inet, $4, $5)`,
      [user.id, tokenHash, invIp, invUa, invFp]
    );

    // Audit
    await db.query(
      `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, user_agent, metadata)
       VALUES ($1, 'accept_invite', 'users', $2, $3, $4, $5)`,
      [user.id, user.id, invIp, invUa, JSON.stringify({ invitationId: invitation.id, role: invitation.role_name })]
    );

    logger.info(`Invitation accepted: ${user.email} as ${invitation.role_name}`);

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        companyId: user.company_id,
        roles,
        permissions,
      },
      ...tokens,
    });
  } catch (err) {
    logger.error("Accept invitation error", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
