const { db } = require("/app/shared/database/postgres");
const { parsePagination } = require("/app/shared/utils/validator");

exports.findAll = async (query, user) => {
  const { limit, offset } = parsePagination(query);
  const conditions = [];
  const params = [];
  let idx = 1;

  if (!user.roles.includes("admin") && user.companyId) {
    conditions.push(`EXISTS (
      SELECT 1 FROM applications ap JOIN jobs j ON j.id = ap.job_id
      WHERE ap.candidate_id = c.id AND j.company_id = $${idx++}
    )`);
    params.push(user.companyId);
  }
  if (query.status) {
    conditions.push(`c.status = $${idx++}`);
    params.push(query.status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit, offset);

  const { rows } = await db.query(
    `SELECT c.id, c.first_name, c.last_name, c.email, c.phone, c.status,
            c.headline, c.created_at
     FROM candidates c
     ${where}
     ORDER BY c.created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );

  return rows.map((c) => ({
    id: c.id, firstName: c.first_name, lastName: c.last_name,
    email: c.email, phone: c.phone, status: c.status || "new",
    headline: c.headline, createdAt: c.created_at,
  }));
};

exports.findSubmittedByAgency = async (userId) => {
  const { rows } = await db.query(
    `SELECT c.id, CONCAT(c.first_name,' ',c.last_name) AS name, c.email,
            j.title AS job_title, ap.applied_at AS submitted_at, ap.status
     FROM applications ap
     JOIN candidates c ON c.id = ap.candidate_id
     JOIN jobs j ON j.id = ap.job_id
     JOIN agency_job_assignments aja ON aja.job_id = j.id AND aja.agency_user_id = $1
     ORDER BY ap.applied_at DESC`,
    [userId]
  );
  return rows.map((r) => ({
    id: r.id, name: r.name, email: r.email,
    jobTitle: r.job_title, submittedAt: r.submitted_at, status: r.status,
  }));
};

exports.findById = async (id) => {
  const { rows } = await db.query(
    `SELECT id, email, phone, first_name, last_name, resume_url, status,
            headline, summary, location, linkedin_url, created_at
     FROM candidates WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
};

exports.getSkills = async (candidateId) => {
  const { rows } = await db.query(
    `SELECT s.id, s.name, cs.years, cs.source
     FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
     WHERE cs.candidate_id = $1`,
    [candidateId]
  );
  return rows;
};

exports.getExperience = async (candidateId) => {
  const { rows } = await db.query(
    "SELECT * FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC",
    [candidateId]
  );
  return rows;
};

exports.getEducation = async (candidateId) => {
  const { rows } = await db.query(
    "SELECT * FROM candidate_education WHERE candidate_id = $1 ORDER BY start_date DESC",
    [candidateId]
  );
  return rows;
};

exports.getResumes = async (candidateId) => {
  const { rows } = await db.query(
    `SELECT id, file_name, file_url, mime_type, file_size, is_primary, uploaded_at
     FROM candidate_resumes WHERE candidate_id = $1 ORDER BY uploaded_at DESC`,
    [candidateId]
  );
  return rows;
};

exports.update = async (id, data) => {
  const sets = ["updated_at = NOW()"];
  const params = [];
  let idx = 1;
  const map = {
    firstName: "first_name", lastName: "last_name", phone: "phone",
    headline: "headline", summary: "summary", location: "location",
    linkedinUrl: "linkedin_url", status: "status",
  };
  for (const [key, col] of Object.entries(map)) {
    if (data[key] !== undefined) { sets.push(`${col} = $${idx++}`); params.push(data[key]); }
  }
  params.push(id);
  const { rows } = await db.query(
    `UPDATE candidates SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
    params
  );
  return rows[0] || null;
};

exports.replaceSkills = async (candidateId, skills) => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM candidate_skills WHERE candidate_id = $1 AND source = 'manual'", [candidateId]);
    for (const s of skills) {
      const trimmed = s.name.trim().toLowerCase();
      if (!trimmed) continue;
      const { rows } = await client.query(
        `INSERT INTO skills (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [trimmed]
      );
      await client.query(
        `INSERT INTO candidate_skills (candidate_id, skill_id, years, source)
         VALUES ($1, $2, $3, 'manual')
         ON CONFLICT (candidate_id, skill_id) DO UPDATE SET years = $3, source = 'manual'`,
        [candidateId, rows[0].id, s.years ?? null]
      );
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  return exports.getSkills(candidateId);
};

exports.insertExperience = async (candidateId, data) => {
  const { rows } = await db.query(
    `INSERT INTO candidate_experience (candidate_id, company_name, title, start_date, end_date, description)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [candidateId, data.companyName, data.title, data.startDate || null, data.endDate || null, data.description || null]
  );
  return rows[0];
};

exports.insertEducation = async (candidateId, data) => {
  const { rows } = await db.query(
    `INSERT INTO candidate_education (candidate_id, institution, degree, field_of_study, start_date, end_date)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [candidateId, data.institution, data.degree || null, data.fieldOfStudy || null, data.startDate || null, data.endDate || null]
  );
  return rows[0];
};
