import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../db";
import { logger } from "../logger";

// ───────── Device Fingerprint ─────────
// Derives a hash from User-Agent + Accept-Language + a client-supplied fingerprint header.
// Not a perfect identifier, but adds friction to session hijacking.

export interface SecurityMeta {
  ip: string;
  userAgent: string;
  fingerprint: string;
}

export function extractSecurityMeta(req: Request): SecurityMeta {
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ?? req.ip ?? "0.0.0.0";
  const userAgent = (req.headers["user-agent"] as string) || "unknown";
  const clientHint = (req.headers["x-device-fingerprint"] as string) || "";
  const acceptLang = (req.headers["accept-language"] as string) || "";

  const raw = `${userAgent}|${acceptLang}|${clientHint}`;
  const fingerprint = crypto.createHash("sha256").update(raw).digest("hex");

  return { ip, userAgent, fingerprint };
}

// ───────── Login-Attempt Throttling ─────────
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MINUTES = 15;

export async function checkLoginAttempts(identifier: string, ip: string): Promise<{ blocked: boolean; remaining: number }> {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS failed
     FROM login_attempts
     WHERE identifier = $1 AND success = FALSE
       AND created_at > NOW() - ($2 * INTERVAL '1 minute')`,
    [identifier, LOCKOUT_WINDOW_MINUTES]
  );
  const failed = rows[0]?.failed ?? 0;
  if (failed >= MAX_FAILED_ATTEMPTS) {
    logger.warn(`Login throttled: identifier=${identifier} ip=${ip} failed=${failed}`);
    return { blocked: true, remaining: 0 };
  }
  return { blocked: false, remaining: MAX_FAILED_ATTEMPTS - failed };
}

export async function recordLoginAttempt(identifier: string, ip: string, userAgent: string, success: boolean) {
  await db.query(
    `INSERT INTO login_attempts (identifier, ip_address, user_agent, success) VALUES ($1, $2::inet, $3, $4)`,
    [identifier, ip, userAgent, success]
  ).catch((err) => logger.error("Failed to record login attempt", err));
}

// ───────── OTP Attempt Throttling ─────────
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCKOUT_WINDOW_MINUTES = 15;

export async function checkOtpAttempts(candidateId: string, ip: string): Promise<{ blocked: boolean }> {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS failed
     FROM otp_attempts
     WHERE candidate_id = $1 AND success = FALSE
       AND created_at > NOW() - ($2 * INTERVAL '1 minute')`,
    [candidateId, OTP_LOCKOUT_WINDOW_MINUTES]
  );
  const failed = rows[0]?.failed ?? 0;
  if (failed >= MAX_OTP_ATTEMPTS) {
    logger.warn(`OTP throttled: candidate=${candidateId} ip=${ip} failed=${failed}`);
    return { blocked: true };
  }
  return { blocked: false };
}

export async function recordOtpAttempt(candidateId: string, ip: string, success: boolean) {
  await db.query(
    `INSERT INTO otp_attempts (candidate_id, ip_address, success) VALUES ($1, $2::inet, $3)`,
    [candidateId, ip, success]
  ).catch((err) => logger.error("Failed to record OTP attempt", err));
}

// ───────── Password Complexity ─────────
const MIN_PASSWORD_LENGTH = 8;

export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (!/[A-Z]/.test(password)) return "Password must contain at least one uppercase letter";
  if (!/[a-z]/.test(password)) return "Password must contain at least one lowercase letter";
  if (!/[0-9]/.test(password)) return "Password must contain at least one digit";
  return null;
}

// ───────── Fingerprint Validation for Refresh Tokens ─────────
const ALLOWED_TOKEN_TABLES = new Set(["refresh_tokens", "candidate_refresh_tokens"]);

export async function validateRefreshFingerprint(
  tokenId: string,
  table: "refresh_tokens" | "candidate_refresh_tokens",
  currentFingerprint: string
): Promise<boolean> {
  if (!ALLOWED_TOKEN_TABLES.has(table)) {
    logger.error(`validateRefreshFingerprint: disallowed table name "${table}"`);
    return false;
  }
  const { rows } = await db.query(
    `SELECT device_fingerprint FROM ${table} WHERE id = $1`,
    [tokenId]
  );
  if (rows.length === 0) return false;
  const stored = rows[0].device_fingerprint;
  // If no fingerprint was stored (legacy tokens), allow but log
  if (!stored) {
    logger.warn(`Refresh token ${tokenId} has no stored fingerprint — allowing`);
    return true;
  }
  if (stored !== currentFingerprint) {
    logger.warn(`Fingerprint mismatch on refresh token ${tokenId}: stored=${stored.slice(0, 8)}… current=${currentFingerprint.slice(0, 8)}…`);
    return false;
  }
  return true;
}
