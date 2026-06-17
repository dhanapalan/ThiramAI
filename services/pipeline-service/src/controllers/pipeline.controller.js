const pipelineService = require("../services/pipeline.service");
const { createLogger } = require("/app/shared/utils/logger");

const logger = createLogger("pipeline-controller");

exports.listStages = async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const stages = await pipelineService.listStages(companyId);
    res.json(stages);
  } catch (err) {
    logger.error("List pipeline stages error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.createStage = async (req, res) => {
  try {
    const { name, display, position, color } = req.body;
    if (!name || !display) {
      return res.status(400).json({ error: "name and display are required" });
    }
    const companyId = req.user.companyId;
    if (!companyId) {
      return res.status(400).json({ error: "No company associated with user" });
    }
    const stage = await pipelineService.createStage({
      companyId,
      name: name.trim().toLowerCase(),
      display,
      position: position ?? 99,
      color: color || null,
    });
    res.status(201).json(stage);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Stage already exists for this company" });
    }
    logger.error("Create pipeline stage error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.board = async (req, res) => {
  try {
    const { jobId } = req.query;
    const companyId = req.user.companyId;
    const isAdmin = req.user.roles.includes("admin");
    const rows = await pipelineService.getBoard({ companyId, isAdmin, jobId });

    // Group by stage for kanban view
    const stages = new Map();
    for (const r of rows) {
      const key = r.stage_id;
      if (!stages.has(key)) {
        stages.set(key, {
          stage: {
            id: r.stage_id,
            name: r.stage_name,
            display: r.stage_display,
            position: r.stage_position,
            color: r.stage_color,
          },
          candidates: [],
        });
      }
      stages.get(key).candidates.push({
        pipelineId: r.pipeline_id,
        applicationId: r.application_id,
        candidateId: r.candidate_id,
        firstName: r.first_name,
        lastName: r.last_name,
        email: r.email,
        jobId: r.job_id,
        jobTitle: r.job_title,
        enteredAt: r.entered_at,
      });
    }

    res.json(Array.from(stages.values()));
  } catch (err) {
    logger.error("Pipeline board error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.move = async (req, res) => {
  try {
    const { stageId, notes } = req.body;
    if (!stageId) {
      return res.status(400).json({ error: "stageId is required" });
    }

    const result = await pipelineService.moveCandidate({
      applicationId: req.params.applicationId,
      stageId,
      notes,
      userId: req.user.userId,
      companyId: req.user.companyId,
      isAdmin: req.user.roles.includes("admin"),
      ip: req.ip,
    });

    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }

    res.json({ message: "Candidate moved", applicationId: req.params.applicationId, stageId });
  } catch (err) {
    logger.error("Pipeline move error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.history = async (req, res) => {
  try {
    const rows = await pipelineService.getHistory(req.params.applicationId);
    res.json(rows);
  } catch (err) {
    logger.error("Pipeline history error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};
