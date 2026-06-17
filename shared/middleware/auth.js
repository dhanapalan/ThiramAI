const jwt = require("jsonwebtoken");
const { JWT_ISSUER, JWT_AUDIENCE_USER } = require("../config/constants");

const JWT_SECRET = process.env.JWT_SECRET || "change-me-in-production";

/** Verify JWT and attach req.user */
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or malformed token" });
  }
  try {
    const token = header.slice(7);
    req.user = jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE_USER,
    });
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

/** Require ALL listed roles (OR logic — user needs at least one) */
function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    if (!req.user.roles.some((r) => allowed.includes(r))) {
      return res.status(403).json({ error: "Insufficient role" });
    }
    next();
  };
}

/** Require ALL listed permissions (AND logic) */
function requirePermission(...needed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    if (!needed.every((p) => req.user.permissions.includes(p))) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }
    next();
  };
}

/** Require at least ONE of the listed permissions (OR logic) */
function requireAnyPermission(...any) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    if (!any.some((p) => req.user.permissions.includes(p))) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }
    next();
  };
}

module.exports = {
  authenticate,
  requireRole,
  requirePermission,
  requireAnyPermission,
};
