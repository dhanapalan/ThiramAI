/**
 * Company-scoped tenant isolation middleware.
 * Ensures non-admin users can only access their own company's resources.
 */
function requireCompanyAccess(paramName = "companyId") {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Not authenticated" });
    if (req.user.roles.includes("admin")) return next();

    const target = req.params[paramName] || req.body?.[paramName];
    if (target && target !== req.user.companyId) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    next();
  };
}

module.exports = { requireCompanyAccess };
