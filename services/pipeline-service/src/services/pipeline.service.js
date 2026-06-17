const { db } = require("/app/shared/database/postgres");
const { createLogger } = require("/app/shared/utils/logger");

const logger = createLogger("pipeline-service");

const STAGE_TO_APP_STATUS = {
  applied: "applied",
  pending_approval: "reviewing",
  screening: "screening",
  interview: "interviewing",
  assessment: "interviewing",
  offer: "offered",
  hired: "hired",
  rejected: "rejected",
};

exports.listStages = async (companyId) => {
  const { rows } = await db.query(
    `SELECT id, name, display, position, color, company_id
     FROM pipeline_stages
     WHERE company_id IS NULL OR company_id = $1
     ORDER BY position ASC`,
    [companyId]
  );
  return rows;
};

exports.createStage = async ({ companyId, name, display, position, color }) => {
  const { rows } = await db.query(
    `INSERT INTO pipeline_stages (company_id, name, display, position, color)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [companyId, name, display, position, color]
  );
  return rows[0];
};

exports.getBoard = async ({ companyId, isAdmin, jobId }) => {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (!isAdmin && companyId) {
    conditions.push(`j.company_id = $${idx++}`);
    params.push(companyId);
  }
  if (jobId) {
    conditions.push(`a.job_id = $${idx++}`);
    params.push(jobId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const { rows } = await db.query(
    `SELECT cp.id AS pipeline_id,
            a.id AS application_id,
            c.id AS candidate_id,
            c.first_name, c.last_name, c.email,
            j.id AS job_id, j.title AS job_title,
            ps.id AS stage_id, ps.name AS stage_name, ps.display AS stage_display,
            ps.position AS stage_position, ps.color AS stage_color,
            cp.entered_at
     FROM candidate_pipeline cp
     JOIN applications a ON a.id = cp.application_id
     JOIN candidates c ON c.id = a.candidate_id
     JOIN jobs j ON j.id = a.job_id
     JOIN pipeline_stages ps ON ps.id = cp.stage_id
     ${where}
     ORDER BY ps.position ASC, cp.entered_at ASC`,
    params
  );
  return rows;
};

exports.moveCandidate = async ({ applicationId, stageId, notes, userId, companyId, isAdmin, ip }) => {
  // Verify application
  const { rows: appRows } = await db.query(
    `SELECT a.id, j.company_id FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = $1`,
    [applicationId]
  );
  if (appRows.length === 0) return { error: "Application not found", status: 404 };

  // Tenant isolation
  if (!isAdmin && companyId && appRows[0].company_id !== companyId) {
    return { error: "Cross-tenant access denied", status: 403 };
  }

  // Verify stage
  const { rows: stageRows } = await db.query("SELECT id FROM pipeline_stages WHERE id = $1", [stageId]);
  if (stageRows.length === 0) return { error: "Pipeline stage not found", status: 404 };

  // Get current stage
  const { rows: currentRows } = await db.query(
    "SELECT stage_id FROM candidate_pipeline WHERE application_id = $1",
    [applicationId]
  );
  const fromStageId = currentRows.length > 0 ? currentRows[0].stage_id : null;

  // Upsert pipeline position
  await db.query(
    `INSERT INTO candidate_pipeline (application_id, stage_id, entered_at, updated_at)
     VALUES ($1, $2, NOW(), NOW())
     ON CONFLICT (application_id)
     DO UPDATE SET stage_id = $2, updated_at = NOW()`,
    [applicationId, stageId]
  );

  // Record history
  await db.query(
    `INSERT INTO pipeline_history (application_id, from_stage_id, to_stage_id, changed_by, notes)
     VALUES ($1, $2, $3, $4, $5)`,
    [applicationId, fromStageId, stageId, userId, notes || null]
  );

  // Sync application status
  const { rows: stageInfo } = await db.query("SELECT name FROM pipeline_stages WHERE id = $1", [stageId]);
  const mappedStatus = STAGE_TO_APP_STATUS[stageInfo[0]?.name];
  if (mappedStatus) {
    await db.query(
      "UPDATE applications SET status = $1, updated_at = NOW() WHERE id = $2",
      [mappedStatus, applicationId]
    );
  }

  // Audit log
  await db.query(
    `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
     VALUES ($1, 'pipeline_move', 'applications', $2, $3, $4)`,
    [userId, applicationId, ip, JSON.stringify({ from: fromStageId, to: stageId })]
  );

  return { success: true };
};

exports.getHistory = async (applicationId) => {
  const { rows } = await db.query(
    `SELECT ph.id, ph.notes, ph.created_at,
            fs.display AS from_stage, ts.display AS to_stage,
            u.email AS changed_by_email
     FROM pipeline_history ph
     LEFT JOIN pipeline_stages fs ON fs.id = ph.from_stage_id
     JOIN pipeline_stages ts ON ts.id = ph.to_stage_id
     LEFT JOIN users u ON u.id = ph.changed_by
     WHERE ph.application_id = $1
     ORDER BY ph.created_at DESC`,
    [applicationId]
  );
  return rows;
};
