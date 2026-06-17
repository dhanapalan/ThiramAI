const { db } = require("/app/shared/database/postgres");

exports.candidateExists = async (candidateId) => {
  const { rows } = await db.query("SELECT id FROM candidates WHERE id = $1", [candidateId]);
  return rows.length > 0;
};

exports.saveResume = async ({ candidateId, fileUrl, fileName, fileSize, mimeType }) => {
  // Check if first resume → mark as primary
  const { rows: existing } = await db.query(
    "SELECT id FROM candidate_resumes WHERE candidate_id = $1", [candidateId]
  );
  const isPrimary = existing.length === 0;

  const { rows } = await db.query(
    `INSERT INTO candidate_resumes (candidate_id, file_url, file_name, file_size, mime_type, is_primary)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [candidateId, fileUrl, fileName, fileSize, mimeType, isPrimary]
  );

  // Update legacy resume_url on candidate
  if (isPrimary) {
    await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [fileUrl, candidateId]);
  }

  return rows[0];
};

exports.listByCandidateId = async (candidateId) => {
  const { rows } = await db.query(
    `SELECT id, file_name, file_url, mime_type, file_size, is_primary, uploaded_at
     FROM candidate_resumes WHERE candidate_id = $1 ORDER BY uploaded_at DESC`,
    [candidateId]
  );
  return rows;
};

exports.getById = async (id) => {
  const { rows } = await db.query("SELECT * FROM candidate_resumes WHERE id = $1", [id]);
  return rows[0] || null;
};

exports.remove = async (id) => {
  await db.query("DELETE FROM candidate_resumes WHERE id = $1", [id]);
};
