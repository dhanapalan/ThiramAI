const { db } = require("/app/shared/database/postgres");
const { parsePagination } = require("/app/shared/utils/validator");

exports.findAll = async (query, user) => {
  const { limit, offset } = parsePagination(query);
  const conditions = [];
  const params = [];
  let idx = 1;

  if (!user.roles.includes("admin") && user.companyId) {
    conditions.push(`j.company_id = $${idx++}`);
    params.push(user.companyId);
  }
  if (query.status) {
    conditions.push(`j.status = $${idx++}`);
    params.push(query.status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit, offset);

  const { rows } = await db.query(
    `SELECT j.id, j.title, j.department, j.location, j.employment_type,
            j.status, j.published_at, j.created_at,
            c.name AS company_name,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicants
     FROM jobs j
     LEFT JOIN companies c ON c.id = j.company_id
     ${where}
     ORDER BY j.created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    params
  );

  return rows.map((j) => ({
    id: j.id, title: j.title, department: j.department,
    location: j.location, employmentType: j.employment_type,
    status: j.status, publishedAt: j.published_at,
    createdAt: j.created_at, companyName: j.company_name,
    applicants: parseInt(j.applicants),
  }));
};

exports.findAssigned = async (userId) => {
  const { rows } = await db.query(
    `SELECT j.id, j.title, j.location, j.status,
            c.name AS company,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS openings,
            aja.assigned_at
     FROM agency_job_assignments aja
     JOIN jobs j ON j.id = aja.job_id
     LEFT JOIN companies c ON c.id = j.company_id
     WHERE aja.agency_user_id = $1
     ORDER BY aja.assigned_at DESC`,
    [userId]
  );
  return rows.map((j) => ({
    id: j.id, title: j.title, company: j.company,
    location: j.location, status: j.status,
    openings: parseInt(j.openings), assignedAt: j.assigned_at,
  }));
};

exports.create = async (data) => {
  const { rows } = await db.query(
    `INSERT INTO jobs (company_id, title, description, department, location, employment_type, salary_min, salary_max, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [data.companyId, data.title, data.description || null, data.department || null,
     data.location || null, data.employmentType || null, data.salaryMin || null,
     data.salaryMax || null, data.createdBy]
  );
  return rows[0];
};

exports.createWithSkills = async (data, skillNames) => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO jobs (company_id, title, description, department, location, employment_type, salary_min, salary_max, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [data.companyId, data.title, data.description, data.department || null,
       data.location || null, data.employmentType || null, data.salaryMin || null,
       data.salaryMax || null, data.createdBy]
    );
    const jobId = rows[0].id;
    for (const name of skillNames) {
      const trimmed = name.trim().toLowerCase();
      if (!trimmed) continue;
      const { rows: sr } = await client.query(
        `INSERT INTO skills (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [trimmed]
      );
      await client.query(
        `INSERT INTO job_skills (job_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [jobId, sr[0].id]
      );
    }
    await client.query("COMMIT");
    return rows[0];
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
};

exports.findById = async (id) => {
  const { rows } = await db.query(
    `SELECT j.*, c.name AS company_name FROM jobs j LEFT JOIN companies c ON c.id = j.company_id WHERE j.id = $1`,
    [id]
  );
  return rows[0] || null;
};

exports.findRaw = async (id) => {
  const { rows } = await db.query("SELECT id, company_id FROM jobs WHERE id = $1", [id]);
  return rows[0] || null;
};

exports.getSkills = async (jobId) => {
  const { rows } = await db.query(
    `SELECT s.id, s.name FROM job_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_id = $1`,
    [jobId]
  );
  return rows;
};

exports.update = async (id, data) => {
  const sets = ["updated_at = NOW()"];
  const params = [];
  let idx = 1;
  const map = { title: "title", description: "description", department: "department", location: "location", status: "status" };
  for (const [key, col] of Object.entries(map)) {
    if (data[key] !== undefined) { sets.push(`${col} = $${idx++}`); params.push(data[key]); }
  }
  if (data.status === "open") sets.push("published_at = COALESCE(published_at, NOW())");
  params.push(id);
  const { rows } = await db.query(`UPDATE jobs SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`, params);
  return rows[0] || null;
};

exports.remove = async (id) => {
  await db.query("DELETE FROM jobs WHERE id = $1", [id]);
};

exports.findVersions = async (jobId) => {
  const { rows } = await db.query(
    "SELECT * FROM job_versions WHERE job_id = $1 ORDER BY version DESC", [jobId]
  );
  return rows;
};

exports.findStatusHistory = async (jobId) => {
  const { rows } = await db.query(
    `SELECT h.*, u.email AS changed_by_email
     FROM job_status_history h LEFT JOIN users u ON u.id = h.changed_by
     WHERE h.job_id = $1 ORDER BY h.created_at DESC`, [jobId]
  );
  return rows;
};

exports.auditLog = async (userId, action, resource, resourceId, ip, metadata) => {
  await db.query(
    `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata) VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, action, resource, resourceId, ip, metadata ? JSON.stringify(metadata) : null]
  );
};
