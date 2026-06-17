const companyService = require("../services/company.service");
const { createLogger } = require("/app/shared/utils/logger");

const logger = createLogger("company-controller");

exports.list = async (req, res) => {
  try {
    const companies = await companyService.listCompanies();
    res.json(companies);
  } catch (err) {
    logger.error("List companies error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.create = async (req, res) => {
  try {
    const company = await companyService.createCompany(req.body, req.user, req.ip);
    res.status(201).json(company);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    if (err.code === "23505") {
      return res.status(409).json({ error: "Company slug already exists" });
    }
    logger.error("Create company error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getById = async (req, res) => {
  try {
    if (!req.user.roles.includes("admin") && req.user.companyId !== req.params.id) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    const company = await companyService.getCompanyById(req.params.id);
    if (!company) return res.status(404).json({ error: "Company not found" });
    res.json(company);
  } catch (err) {
    logger.error("Get company error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.update = async (req, res) => {
  try {
    if (!req.user.roles.includes("admin") && req.user.companyId !== req.params.id) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    const company = await companyService.updateCompany(req.params.id, req.body, req.user, req.ip);
    if (!company) return res.status(404).json({ error: "Company not found" });
    res.json(company);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    logger.error("Update company error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.invite = async (req, res) => {
  try {
    if (!req.user.roles.includes("admin") && req.user.companyId !== req.params.id) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    const { email, roleId } = req.body;
    if (!email || !roleId) {
      return res.status(400).json({ error: "email and roleId are required" });
    }
    const invitation = await companyService.inviteUser(req.params.id, email, roleId, req.user);
    res.status(201).json(invitation);
  } catch (err) {
    logger.error("Invite user error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getSettings = async (req, res) => {
  try {
    if (!req.user.roles.includes("admin") && req.user.companyId !== req.params.id) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    const settings = await companyService.getSettings(req.params.id);
    res.json(settings);
  } catch (err) {
    logger.error("Get settings error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    if (!req.user.roles.includes("admin") && req.user.companyId !== req.params.id) {
      return res.status(403).json({ error: "Cross-tenant access denied" });
    }
    const settings = await companyService.updateSettings(req.params.id, req.body);
    res.json(settings);
  } catch (err) {
    logger.error("Update settings error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};
