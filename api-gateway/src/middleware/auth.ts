import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import { db } from "../db";
import { logger } from "../logger";
import { redis } from "../redis";

if (!process.env.JWT_SECRET) {
  logger.error("FATAL: JWT_SECRET environment variable is not set. Refusing to start.");
  process.exit(1);
}
const JWT_SECRET = process.env.JWT_SECRET;

export const JWT_ISSUER = "hiring-platform";
export const JWT_AUDIENCE_USER = "hp:user";
export const JWT_AUDIENCE_CANDIDATE = "hp:candidate";

// ───────── Types ─────────
export interface JwtPayload {
  userId: string;
  email: string;
  companyId: string | null;
  roles: string[];        // role names
  permissions: string[];  // granular permission names, e.g. "create_job"
  jti?: string;           // JWT ID — used for access-token blacklisting on logout
}

export interface CandidateJwtPayload {
  candidateId: string;
  email: string;
}

export interface AuthRequest extends Request {
  user?: JwtPayload;
  candidate?: CandidateJwtPayload;
}

// ───────── JWT Authentication ─────────
export async function authenticate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or malformed token" });
    return;
  }

  try {
    const token = header.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE_USER,
    }) as JwtPayload;

    // Check token blacklist (fail-open: allow through if Redis is unavailable)
    if (decoded.jti) {
      try {
        const blacklisted = await redis.get(`token:blacklist:${decoded.jti}`);
        if (blacklisted) {
          res.status(401).json({ error: "Token has been revoked" });
          return;
        }
      } catch {
        // Redis unavailable — allow through rather than blocking all traffic
      }
    }

    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

// ───────── Candidate JWT Authentication ─────────
export function authenticateCandidate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or malformed token" });
    return;
  }

  try {
    const token = header.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE_CANDIDATE,
    }) as CandidateJwtPayload;
    req.candidate = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Accept either a staff JWT or a candidate JWT.
// This is used for shared routes where both audiences can legitimately act,
// while downstream handlers still enforce ownership/permissions.
export function authenticateAny(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or malformed token" });
    return;
  }

  const token = header.slice(7);

  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE_USER,
    }) as JwtPayload;
    req.user = decoded;
    next();
    return;
  } catch {
    // Fall through to candidate verification.
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE_CANDIDATE,
    }) as CandidateJwtPayload;
    req.candidate = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

// ───────── Structured denial logging ─────────
function logDenial(req: AuthRequest, gateType: string, required: string[]) {
  const userId = req.user?.userId ?? "unknown";
  logger.warn(
    `RBAC denied: user=${userId} gate=${gateType} had=[${
      gateType.startsWith("role") ? req.user?.roles : req.user?.permissions
    }] needed=[${required}] path=${req.method} ${req.originalUrl}`
  );
  // Fire-and-forget audit row — do not block the response
  db.query(
    `INSERT INTO audit_log (user_id, action, resource, ip_address, metadata)
     VALUES ($1, 'access_denied', $2, $3, $4)`,
    [
      req.user?.userId || null,
      `${req.method} ${req.originalUrl}`,
      req.ip,
      JSON.stringify({ gate: gateType, required }),
    ]
  ).catch(() => {});
}

// ───────── Role gate ─────────
// Usage: requireRole("admin", "recruiter")
export function requireRole(...allowed: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const has = req.user.roles.some((r) => allowed.includes(r));
    if (!has) {
      logDenial(req, "role", allowed);
      res.status(403).json({ error: "Insufficient role" });
      return;
    }
    next();
  };
}

// ───────── Permission gate ─────────
// Usage: requirePermission("create_job")   — user must have ALL listed permissions (AND)
export function requirePermission(...needed: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const has = needed.every((p) => req.user!.permissions.includes(p));
    if (!has) {
      logDenial(req, "permission", needed);
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}

// ───────── Permission gate (OR) ─────────
// Usage: requireAnyPermission("view_interviews", "conduct_interview")
// User needs AT LEAST ONE of the listed permissions.
export function requireAnyPermission(...any: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const has = any.some((p) => req.user!.permissions.includes(p));
    if (!has) {
      logDenial(req, "permission(any)", any);
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}

// ───────── Self-access gate ─────────
// Allows users to access their own resource even without explicit permission.
// Falls through to the next middleware if the user owns the resource.
// Usage: requireSelfOr("edit_user")  → passes if user.id === :id OR user has edit_user
export function requireSelfOr(...fallbackPerms: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    // Self-access: user editing/viewing their own record
    if (req.params.id === req.user.userId) {
      next();
      return;
    }
    // Otherwise require the fallback permission(s)
    const has = fallbackPerms.every((p) => req.user!.permissions.includes(p));
    if (!has) {
      logDenial(req, "self-or-permission", fallbackPerms);
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}

// ───────── Company-scoped tenant isolation ─────────
// Ensures the authenticated user belongs to the company referenced in the request.
export function requireCompanyAccess(paramName = "companyId") {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    // Platform admins bypass tenant check
    if (req.user.roles.includes("admin")) {
      next();
      return;
    }
    const targetCompany = req.params[paramName] || req.body?.[paramName];
    if (targetCompany && targetCompany !== req.user.companyId) {
      res.status(403).json({ error: "Cross-tenant access denied" });
      return;
    }
    next();
  };
}

// ───────── Helper: build permissions list for a user ─────────
export async function loadUserPermissions(
  userId: string
): Promise<{ roles: string[]; permissions: string[] }> {
  const { rows } = await db.query(
    `SELECT DISTINCT r.name AS role,
            p.name AS perm
     FROM user_roles ur
     JOIN roles r        ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p       ON p.id = rp.permission_id
     WHERE ur.user_id = $1`,
    [userId]
  );

  const roles = [...new Set(rows.map((r: any) => r.role))];
  const permissions = rows
    .map((r: any) => r.perm)
    .filter(Boolean) as string[];

  return { roles: roles as string[], permissions: [...new Set(permissions)] };
}

// ───────── Helper: sign token pair ─────────
export function signTokens(payload: JwtPayload) {
  const jti = randomUUID(); // Unique ID — stored in Redis blacklist on logout
  const accessToken = jwt.sign({ ...payload, jti }, JWT_SECRET, {
    expiresIn: "15m",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE_USER,
  });
  const refreshToken = jwt.sign(
    { userId: payload.userId, type: "refresh", jti: randomUUID() },
    JWT_SECRET,
    { expiresIn: "7d", issuer: JWT_ISSUER, audience: JWT_AUDIENCE_USER }
  );
  return { accessToken, refreshToken };
}

export function signCandidateToken(payload: CandidateJwtPayload) {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: "6h", // Longer session for interviews
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE_CANDIDATE,
  });
}
