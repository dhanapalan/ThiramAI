const candidateService = require("../services/candidate.service");
const { createLogger } = require("/app/shared/utils/logger");

const logger = createLogger("candidate-controller");

exports.list = async (req, res) => {
  try {
    const candidates = await candidateService.listCandidates(req.query, req.user);
    res.json(candidates);
  } catch (err) {
    logger.error("List candidates error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.listSubmitted = async (req, res) => {
  try {
    const candidates = await candidateService.listSubmitted(req.user.userId);
    res.json(candidates);
  } catch (err) {
    logger.error("List submitted error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getById = async (req, res) => {
  try {
    const candidate = await candidateService.getCandidateById(req.params.id);
    if (!candidate) return res.status(404).json({ error: "Candidate not found" });
    res.json(candidate);
  } catch (err) {
    logger.error("Get candidate error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.update = async (req, res) => {
  try {
    const candidate = await candidateService.updateCandidate(req.params.id, req.body);
    if (!candidate) return res.status(404).json({ error: "Candidate not found" });
    res.json(candidate);
  } catch (err) {
    logger.error("Update candidate error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.setSkills = async (req, res) => {
  try {
    const { skills } = req.body;
    if (!Array.isArray(skills)) return res.status(400).json({ error: "skills must be an array" });
    const result = await candidateService.setSkills(req.params.id, skills);
    res.json(result);
  } catch (err) {
    logger.error("Set skills error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.addExperience = async (req, res) => {
  try {
    const { companyName, title } = req.body;
    if (!companyName || !title) return res.status(400).json({ error: "companyName and title are required" });
    const exp = await candidateService.addExperience(req.params.id, req.body);
    res.status(201).json(exp);
  } catch (err) {
    logger.error("Add experience error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.addEducation = async (req, res) => {
  try {
    const { institution } = req.body;
    if (!institution) return res.status(400).json({ error: "institution is required" });
    const edu = await candidateService.addEducation(req.params.id, req.body);
    res.status(201).json(edu);
  } catch (err) {
    logger.error("Add education error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};
