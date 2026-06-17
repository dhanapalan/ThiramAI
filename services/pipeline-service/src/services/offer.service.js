const { db } = require("/app/shared/database/postgres");
const { createLogger } = require("/app/shared/utils/logger");
const { randomUUID } = require("crypto");

const logger = createLogger("offer-service");

exports.listOffers = async ({ companyId, jobId, candidateId }) => {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (jobId) {
    conditions.push(`o.job_id = $${idx++}`);
    params.push(jobId);
  }
  if (candidateId) {
    conditions.push(`o.candidate_id = $${idx++}`);
    params.push(candidateId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const { rows } = await db.query(
    `SELECT o.*,
            c.first_name || ' ' || c.last_name AS "candidateName",
            c.email AS "candidateEmail",
            j.title AS "jobTitle"
     FROM offers o
     JOIN candidates c ON c.id = o.candidate_id
     JOIN jobs j ON j.id = o.job_id
     ${where}
     ORDER BY o.created_at DESC`,
    params
  );
  return rows;
};

exports.getOffer = async (id) => {
  const { rows } = await db.query(
    `SELECT o.*,
            c.first_name || ' ' || c.last_name AS "candidateName",
            c.email AS "candidateEmail",
            j.title AS "jobTitle"
     FROM offers o
     JOIN candidates c ON c.id = o.candidate_id
     JOIN jobs j ON j.id = o.job_id
     WHERE o.id = $1`,
    [id]
  );
  return rows[0];
};

exports.createOffer = async ({ candidateId, jobId, salary, bonus, equity, startDate, createdBy }) => {
  const { rows } = await db.query(
    `INSERT INTO offers (candidate_id, job_id, salary, bonus, equity, start_date, created_by, offer_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING *`,
    [candidateId, jobId, salary, bonus, equity, startDate, createdBy]
  );
  return rows[0];
};

exports.updateOffer = async (id, updates) => {
  const fields = [];
  const params = [id];
  let idx = 2;

  const allowedFields = ["salary", "bonus", "equity", "start_date", "offer_status", "notes"];
  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      fields.push(`${field} = $${idx++}`);
      params.push(updates[field]);
    }
  }

  if (fields.length === 0) return null;

  const { rows } = await db.query(
    `UPDATE offers SET ${fields.join(", ")}, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    params
  );
  return rows[0];
};

exports.deleteOffer = async (id) => {
  await db.query("DELETE FROM offers WHERE id = $1", [id]);
  return { success: true };
};

// ─── Signing workflow ────────────────────────────────────────────────────────

exports.sendOffer = async (id, { expiresInDays = 7, notes } = {}) => {
  const signingToken = randomUUID();
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + Number(expiresInDays));

  const { rows } = await db.query(
    `UPDATE offers
     SET offer_status  = 'sent',
         signing_token = $2,
         expires_at    = $3,
         notes         = COALESCE($4, notes),
         updated_at    = NOW()
     WHERE id = $1 AND offer_status = 'draft'
     RETURNING *`,
    [id, signingToken, expiresAt, notes || null]
  );
  if (!rows[0]) throw new Error("Offer not found or is not in draft status");
  return exports.getOffer(id);
};

exports.getOfferByToken = async (token) => {
  const { rows } = await db.query(
    `SELECT o.*,
            c.first_name || ' ' || c.last_name AS "candidateName",
            c.email AS "candidateEmail",
            j.title AS "jobTitle"
     FROM offers o
     JOIN candidates c ON c.id = o.candidate_id
     JOIN jobs j ON j.id = o.job_id
     WHERE o.signing_token = $1`,
    [token]
  );
  const offer = rows[0];
  if (!offer) return null;

  // Auto-expire if window has passed
  if (
    offer.offer_status === "sent" &&
    offer.expires_at &&
    new Date(offer.expires_at) < new Date()
  ) {
    await db.query(
      "UPDATE offers SET offer_status = 'expired', updated_at = NOW() WHERE id = $1",
      [offer.id]
    );
    offer.offer_status = "expired";
  }

  return offer;
};

exports.signOffer = async (token, { action, signatureName }) => {
  if (!["accept", "decline"].includes(action)) {
    throw new Error("action must be 'accept' or 'decline'");
  }

  const offer = await exports.getOfferByToken(token);
  if (!offer) throw new Error("Offer not found");
  if (offer.offer_status !== "sent") {
    throw new Error(`Offer cannot be signed — current status: ${offer.offer_status}`);
  }

  const newStatus = action === "accept" ? "accepted" : "declined";

  const { rows } = await db.query(
    `UPDATE offers
     SET offer_status   = $2,
         signed_at      = NOW(),
         signature_name = $3,
         updated_at     = NOW()
     WHERE signing_token = $1
     RETURNING *`,
    [token, newStatus, signatureName || null]
  );
  return rows[0];
};

exports.revokeOffer = async (id) => {
  const { rows } = await db.query(
    `UPDATE offers
     SET offer_status = 'revoked', updated_at = NOW()
     WHERE id = $1 AND offer_status IN ('draft', 'sent')
     RETURNING *`,
    [id]
  );
  if (!rows[0]) throw new Error("Offer not found or cannot be revoked in its current status");
  return rows[0];
};
