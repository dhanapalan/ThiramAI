import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "change-me-in-production";
const JWT_ISSUER = "hiring-platform";
const JWT_AUDIENCE_USER = "hp:user";
const JWT_AUDIENCE_CANDIDATE = "hp:candidate";

export interface JwtPayload {
  userId: string;
  email: string;
  companyId: string | null;
  roles: string[];
  permissions: string[];
}

export interface CandidateJwtPayload {
  candidateId: string;
  email: string;
}

export interface AuthRequest extends Request {
  user?: JwtPayload;
  candidate?: CandidateJwtPayload;
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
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
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function authenticateCandidate(req: AuthRequest, res: Response, next: NextFunction): void {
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

export function requireAnyPermission(...perms: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) { res.status(401).json({ error: "Not authenticated" }); return; }
    if (!req.user.permissions.some((p) => perms.includes(p))) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}
