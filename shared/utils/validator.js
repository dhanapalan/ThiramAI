/** Validate that required fields are present */
function requireFields(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === "");
  if (missing.length > 0) {
    return `Missing required fields: ${missing.join(", ")}`;
  }
  return null;
}

/** Validate slug format (lowercase alphanumeric + hyphens) */
function isValidSlug(slug) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

/** Clamp pagination params */
function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit) || 20));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

module.exports = { requireFields, isValidSlug, parsePagination };
