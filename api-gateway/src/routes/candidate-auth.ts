import { Router, Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db } from "../db";
import { logger } from "../logger";
import { sendOtpEmail } from "../mailer";
import { JWT_ISSUER, JWT_AUDIENCE_CANDIDATE } from "../middleware/auth";
import {
  extractSecurityMeta,
  checkOtpAttempts,
  recordOtpAttempt,
  validateRefreshFingerprint,
} from "../middleware/security";

const JWT_SECRET = process.env.JWT_SECRET!;
const OTP_EXPIRY_MINUTES = 10;
const SALT_ROUNDS = 12;

export const candidateAuthRouter = Router();

// ───────── Types ─────────
interface CandidateJwtPayload {
  candidateId: string;
  email: string;
  role: "candidate";
}

function signCandidateTokens(payload: CandidateJwtPayload) {
  const accessToken = jwt.sign(payload, JWT_SECRET, {
    expiresIn: "15m",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE_CANDIDATE,
  });
  const refreshToken = jwt.sign(
    { candidateId: payload.candidateId, type: "refresh" },
    JWT_SECRET,
    { expiresIn: "7d", issuer: JWT_ISSUER, audience: JWT_AUDIENCE_CANDIDATE }
  );
  return { accessToken, refreshToken };
}

async function storeRefreshToken(
  candidateId: string,
  refreshToken: string,
  ip: string,
  userAgent: string,
  fingerprint: string
) {
  const tokenHash = crypto
    .createHash("sha256")
    .update(refreshToken)
    .digest("hex");
  await db.query(
    `INSERT INTO candidate_refresh_tokens (candidate_id, token_hash, expires_at, ip_address, user_agent, device_fingerprint)
     VALUES ($1, $2, NOW() + INTERVAL '7 days', $3::inet, $4, $5)`,
    [candidateId, tokenHash, ip, userAgent, fingerprint]
  );
}

// ───────── Helper: find-or-create candidate + link identity ─────────
async function findOrCreateByProvider(
  provider: "google" | "linkedin",
  providerId: string,
  email: string,
  firstName: string | null,
  lastName: string | null,
  emailVerified: boolean
): Promise<{ id: string; email: string }> {
  // Check if identity already exists
  const { rows: existing } = await db.query(
    `SELECT c.id, c.email
     FROM candidate_auth_identities cai
     JOIN candidates c ON c.id = cai.candidate_id
     WHERE cai.provider = $1 AND cai.provider_id = $2`,
    [provider, providerId]
  );

  if (existing.length > 0) return existing[0];

  // Only auto-link to an existing email account when the provider confirms
  // that the email address is verified. An unverified OAuth email could be
  // used to hijack an existing account.
  let candidateId: string;

  if (emailVerified) {
    const { rows: byEmail } = await db.query(
      "SELECT id, email FROM candidates WHERE email = $1",
      [email]
    );
    if (byEmail.length > 0) {
      candidateId = byEmail[0].id;
      await db.query(
        `INSERT INTO candidate_auth_identities (candidate_id, provider, provider_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (candidate_id, provider) DO NOTHING`,
        [candidateId, provider, providerId]
      );
      return { id: candidateId, email };
    }
  }

  {
    const { rows: created } = await db.query(
      `INSERT INTO candidates (email, first_name, last_name)
       VALUES ($1, $2, $3) RETURNING id, email`,
      [email, firstName, lastName]
    );
    candidateId = created[0].id;
  }

  // Link identity
  await db.query(
    `INSERT INTO candidate_auth_identities (candidate_id, provider, provider_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (candidate_id, provider) DO NOTHING`,
    [candidateId, provider, providerId]
  );

  return { id: candidateId, email };
}

// ═══════════════ POST /candidate-auth/send-otp ═══════════════
candidateAuthRouter.post(
  "/send-otp",
  async (req: Request, res: Response) => {
    try {
      const { email } = req.body;
      if (!email) {
        res.status(400).json({ error: "email is required" });
        return;
      }

      // Find or create candidate
      let { rows } = await db.query(
        "SELECT id FROM candidates WHERE email = $1",
        [email]
      );

      let candidateId: string;
      if (rows.length === 0) {
        const { rows: created } = await db.query(
          "INSERT INTO candidates (email) VALUES ($1) RETURNING id",
          [email]
        );
        candidateId = created[0].id;

        // Link email identity
        await db.query(
          `INSERT INTO candidate_auth_identities (candidate_id, provider)
           VALUES ($1, 'email')
           ON CONFLICT (candidate_id, provider) DO NOTHING`,
          [candidateId]
        );
      } else {
        candidateId = rows[0].id;
      }

      // Invalidate any pending OTPs
      await db.query(
        `UPDATE candidate_otp SET used = TRUE
         WHERE candidate_id = $1 AND used = FALSE AND expires_at > NOW()`,
        [candidateId]
      );

      // Generate 6-digit OTP
      const otp = crypto.randomInt(100000, 999999).toString();
      const codeHash = await bcrypt.hash(otp, SALT_ROUNDS);

      await db.query(
        `INSERT INTO candidate_otp (candidate_id, code_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '${OTP_EXPIRY_MINUTES} minutes')`,
        [candidateId, codeHash]
      );

      // Candidate doesn't have a direct company_id in the candidates table, 
      // but if we want to support company-specific SMTP for candidates, 
      // we'd need to link candidate to application -> job -> company.
      // For now, OTP usually uses system-wide SMTP.
      await sendOtpEmail(email, otp, OTP_EXPIRY_MINUTES);
      logger.info(`OTP sent to candidate ${candidateId}`);

      res.json({ message: "OTP sent", expiresInMinutes: OTP_EXPIRY_MINUTES });
    } catch (err) {
      logger.error("Send OTP error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ═══════════════ POST /candidate-auth/verify-otp ═══════════════
candidateAuthRouter.post(
  "/verify-otp",
  async (req: Request, res: Response) => {
    const { ip, userAgent, fingerprint } = extractSecurityMeta(req);
    try {
      const { email, otp } = req.body;
      if (!email || !otp) {
        res.status(400).json({ error: "email and otp are required" });
        return;
      }

      const { rows: candidates } = await db.query(
        "SELECT id FROM candidates WHERE email = $1",
        [email]
      );
      if (candidates.length === 0) {
        res.status(401).json({ error: "Invalid credentials" });
        return;
      }

      const candidateId = candidates[0].id;

      // OTP brute-force check
      const { blocked } = await checkOtpAttempts(candidateId, ip);
      if (blocked) {
        res.status(429).json({ error: "Too many failed OTP attempts. Please try again later." });
        return;
      }

      // Get latest unused OTP
      const { rows: otpRows } = await db.query(
        `SELECT id, code_hash FROM candidate_otp
         WHERE candidate_id = $1 AND used = FALSE AND expires_at > NOW()
         ORDER BY created_at DESC LIMIT 1`,
        [candidateId]
      );

      if (otpRows.length === 0) {
        await recordOtpAttempt(candidateId, ip, false);
        res.status(401).json({ error: "OTP expired or not found" });
        return;
      }

      const valid = await bcrypt.compare(otp, otpRows[0].code_hash);
      if (!valid) {
        await recordOtpAttempt(candidateId, ip, false);
        res.status(401).json({ error: "Invalid OTP" });
        return;
      }

      await recordOtpAttempt(candidateId, ip, true);

      // Mark OTP as used
      await db.query(
        "UPDATE candidate_otp SET used = TRUE WHERE id = $1",
        [otpRows[0].id]
      );

      // Issue tokens
      const payload: CandidateJwtPayload = {
        candidateId,
        email,
        role: "candidate",
      };
      const { accessToken, refreshToken } = signCandidateTokens(payload);
      await storeRefreshToken(candidateId, refreshToken, ip, userAgent, fingerprint);

      res.json({ accessToken, refreshToken, candidate: { id: candidateId, email } });
    } catch (err) {
      logger.error("Verify OTP error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ═══════════════ POST /candidate-auth/google ═══════════════
// Expects { idToken } from the frontend after Google Sign-In
candidateAuthRouter.post(
  "/google",
  async (req: Request, res: Response) => {
    try {
      const { idToken } = req.body;
      if (!idToken) {
        res.status(400).json({ error: "idToken is required" });
        return;
      }

      // Verify token with Google's tokeninfo endpoint
      const googleRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
      );
      if (!googleRes.ok) {
        res.status(401).json({ error: "Invalid Google token" });
        return;
      }

      const profile = (await googleRes.json()) as Record<string, string>;
      const { sub, email, given_name, family_name, email_verified } = profile;

      if (!sub || !email) {
        res.status(401).json({ error: "Google token missing required claims" });
        return;
      }

      const candidate = await findOrCreateByProvider(
        "google",
        sub,
        email,
        given_name || null,
        family_name || null,
        email_verified === "true"
      );

      const payload: CandidateJwtPayload = {
        candidateId: candidate.id,
        email: candidate.email,
        role: "candidate",
      };
      const { accessToken, refreshToken } = signCandidateTokens(payload);
      const { ip: gIp, userAgent: gUa, fingerprint: gFp } = extractSecurityMeta(req);
      await storeRefreshToken(candidate.id, refreshToken, gIp, gUa, gFp);

      res.json({ accessToken, refreshToken, candidate });
    } catch (err) {
      logger.error("Google auth error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ═══════════════ POST /candidate-auth/linkedin ═══════════════
// Expects { code, redirectUri } — authorization code from LinkedIn OAuth
candidateAuthRouter.post(
  "/linkedin",
  async (req: Request, res: Response) => {
    try {
      const { code, redirectUri } = req.body;
      if (!code || !redirectUri) {
        res.status(400).json({ error: "code and redirectUri are required" });
        return;
      }

      const clientId = process.env.LINKEDIN_CLIENT_ID;
      const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;

      if (!clientId || !clientSecret) {
        res.status(503).json({ error: "LinkedIn login not configured" });
        return;
      }

      // Exchange code for access token
      const tokenRes = await fetch(
        "https://www.linkedin.com/oauth/v2/accessToken",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            client_id: clientId,
            client_secret: clientSecret,
          }),
        }
      );

      if (!tokenRes.ok) {
        res.status(401).json({ error: "LinkedIn token exchange failed" });
        return;
      }

      const { access_token } = (await tokenRes.json()) as Record<string, string>;

      // Fetch user profile
      const profileRes = await fetch("https://api.linkedin.com/v2/userinfo", {
        headers: { Authorization: `Bearer ${access_token}` },
      });

      if (!profileRes.ok) {
        res.status(401).json({ error: "Failed to fetch LinkedIn profile" });
        return;
      }

      const profile = (await profileRes.json()) as Record<string, string | boolean>;
      const { sub, email, given_name, family_name, email_verified } = profile;

      if (!sub || !email) {
        res.status(401).json({ error: "LinkedIn profile missing required fields" });
        return;
      }

      const candidate = await findOrCreateByProvider(
        "linkedin",
        sub as string,
        email as string,
        (given_name as string) || null,
        (family_name as string) || null,
        email_verified === true || email_verified === "true"
      );

      const payload: CandidateJwtPayload = {
        candidateId: candidate.id,
        email: candidate.email,
        role: "candidate",
      };
      const { accessToken, refreshToken } = signCandidateTokens(payload);
      const { ip: lIp, userAgent: lUa, fingerprint: lFp } = extractSecurityMeta(req);
      await storeRefreshToken(candidate.id, refreshToken, lIp, lUa, lFp);

      res.json({ accessToken, refreshToken, candidate });
    } catch (err) {
      logger.error("LinkedIn auth error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ═══════════════ POST /candidate-auth/refresh ═══════════════
candidateAuthRouter.post(
  "/refresh",
  async (req: Request, res: Response) => {
    const { ip, userAgent, fingerprint } = extractSecurityMeta(req);
    try {
      const { refreshToken } = req.body;
      if (!refreshToken) {
        res.status(400).json({ error: "refreshToken is required" });
        return;
      }

      const decoded = jwt.verify(refreshToken, JWT_SECRET, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE_CANDIDATE,
      }) as {
        candidateId: string;
        type: string;
      };
      if (decoded.type !== "refresh") {
        res.status(401).json({ error: "Invalid token type" });
        return;
      }

      const tokenHash = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

      // Find the token row (with fingerprint) before revoking
      const { rows: tokenRows } = await db.query(
        `SELECT id, device_fingerprint FROM candidate_refresh_tokens
         WHERE token_hash = $1 AND revoked = FALSE AND expires_at > NOW()`,
        [tokenHash]
      );

      if (tokenRows.length === 0) {
        res.status(401).json({ error: "Refresh token revoked or expired" });
        return;
      }

      // Device fingerprint validation
      const fpValid = await validateRefreshFingerprint(
        tokenRows[0].id, "candidate_refresh_tokens", fingerprint
      );
      if (!fpValid) {
        await db.query("UPDATE candidate_refresh_tokens SET revoked = TRUE WHERE id = $1", [tokenRows[0].id]);
        logger.warn(`Candidate suspicious refresh: candidate=${decoded.candidateId} ip=${ip}`);
        res.status(401).json({ error: "Session security check failed" });
        return;
      }

      // Revoke old token
      await db.query(
        "UPDATE candidate_refresh_tokens SET revoked = TRUE WHERE id = $1",
        [tokenRows[0].id]
      );

      // Load candidate
      const { rows } = await db.query(
        "SELECT id, email FROM candidates WHERE id = $1",
        [decoded.candidateId]
      );

      if (rows.length === 0) {
        res.status(401).json({ error: "Candidate not found" });
        return;
      }

      const payload: CandidateJwtPayload = {
        candidateId: rows[0].id,
        email: rows[0].email,
        role: "candidate",
      };
      const tokens = signCandidateTokens(payload);
      await storeRefreshToken(rows[0].id, tokens.refreshToken, ip, userAgent, fingerprint);

      res.json(tokens);
    } catch {
      res.status(401).json({ error: "Invalid or expired refresh token" });
    }
  }
);

// ═══════════════ POST /candidate-auth/logout ═══════════════
candidateAuthRouter.post(
  "/logout",
  async (req: Request, res: Response) => {
    try {
      const { refreshToken } = req.body;
      if (!refreshToken) {
        res.status(400).json({ error: "refreshToken is required" });
        return;
      }

      const tokenHash = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

      await db.query(
        "UPDATE candidate_refresh_tokens SET revoked = TRUE WHERE token_hash = $1",
        [tokenHash]
      );

      res.json({ message: "Logged out" });
    } catch (err) {
      logger.error("Candidate logout error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ═══════════════ GET /candidate-auth/me ═══════════════
candidateAuthRouter.get(
  "/me",
  async (req: Request, res: Response) => {
    try {
      const header = req.headers.authorization;
      if (!header?.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Missing or malformed token" });
      }

      const token = header.slice(7);
      let decoded: CandidateJwtPayload;
      
      try {
        decoded = jwt.verify(
          token,
          JWT_SECRET,
          { issuer: JWT_ISSUER, audience: JWT_AUDIENCE_CANDIDATE }
        ) as CandidateJwtPayload;
      } catch (jwtErr: any) {
        logger.warn("Candidate /me JWT verification failed", { 
          error: jwtErr.message,
          stack: jwtErr.stack 
        });
        return res.status(401).json({ error: "Invalid or expired token" });
      }

      if (!decoded.candidateId) {
        return res.status(401).json({ error: "Invalid token payload" });
      }

      try {
        const { rows } = await db.query(
          `SELECT c.id, c.email, c.phone, c.first_name, c.last_name,
                  c.resume_url, c.created_at,
                  ARRAY_AGG(cai.provider::text) FILTER (WHERE cai.provider IS NOT NULL) AS providers
           FROM candidates c
           LEFT JOIN candidate_auth_identities cai ON cai.candidate_id = c.id
           WHERE c.id = $1
           GROUP BY c.id`,
          [decoded.candidateId]
        );

        if (rows.length === 0) {
          logger.warn("Candidate /me: valid token but candidate not found in DB", {
            candidateId: decoded.candidateId
          });
          return res.status(404).json({ error: "Candidate record not found" });
        }

        const c = rows[0];
        const rawProviders = c.providers;
        const providers: string[] = Array.isArray(rawProviders)
          ? rawProviders.filter(Boolean)
          : [];
        res.json({
          id: c.id,
          email: c.email,
          phone: c.phone,
          firstName: c.first_name,
          lastName: c.last_name,
          resumeUrl: c.resume_url,
          createdAt: c.created_at,
          providers,
        });
      } catch (dbErr: any) {
        logger.error("Candidate /me database error", { 
          error: dbErr.message, 
          candidateId: decoded.candidateId 
        });
        return res.status(500).json({ error: "Internal server error during profile lookup" });
      }
    } catch (err: any) {
      logger.error("Candidate /me unexpected error", { error: err.message });
      res.status(500).json({ error: "An unexpected error occurred" });
    }
  }
);
