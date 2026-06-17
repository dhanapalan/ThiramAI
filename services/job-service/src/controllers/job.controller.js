const jobService = require("../services/job.service");
const { createLogger } = require("/app/shared/utils/logger");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { db: pool } = require("/app/shared/database/postgres");

const logger = createLogger("job-controller");

// --- Resume upload setup ---
const UPLOAD_DIR = path.join(__dirname, "../../uploads/resumes");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    cb(null, allowed.includes(file.mimetype));
  },
});

exports.list = async (req, res) => {
  try {
    const jobs = await jobService.listJobs(req.query, req.user);
    res.json(jobs);
  } catch (err) {
    logger.error("List jobs error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.listAssigned = async (req, res) => {
  try {
    const jobs = await jobService.listAssignedJobs(req.user.userId);
    res.json(jobs);
  } catch (err) {
    logger.error("List assigned jobs error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.create = async (req, res) => {
  try {
    const { title } = req.body;
    if (!title) return res.status(400).json({ error: "title is required" });
    if (!req.user.companyId) return res.status(400).json({ error: "No company associated with user" });

    const job = await jobService.createJob(req.body, req.user, req.ip);
    res.status(201).json(job);
  } catch (err) {
    logger.error("Create job error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.createFromJd = async (req, res) => {
  try {
    const { title } = req.body;
    if (!title) return res.status(400).json({ error: "title is required" });
    if (!req.user.companyId) return res.status(400).json({ error: "No company associated with user" });

    const job = await jobService.createJobFromJd(req.body, req.user, req.ip);
    res.status(201).json(job);
  } catch (err) {
    logger.error("Create job from JD error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getById = async (req, res) => {
  try {
    const job = await jobService.getJobById(req.params.id, req.user);
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json(job);
  } catch (err) {
    if (err.message === "FORBIDDEN") return res.status(403).json({ error: "Cross-tenant access denied" });
    logger.error("Get job error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.update = async (req, res) => {
  try {
    const job = await jobService.updateJob(req.params.id, req.body, req.user);
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json(job);
  } catch (err) {
    if (err.message === "FORBIDDEN") return res.status(403).json({ error: "Cross-tenant access denied" });
    logger.error("Update job error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.remove = async (req, res) => {
  try {
    const deleted = await jobService.deleteJob(req.params.id, req.user, req.ip);
    if (!deleted) return res.status(404).json({ error: "Job not found" });
    res.json({ message: "Job deleted" });
  } catch (err) {
    if (err.message === "FORBIDDEN") return res.status(403).json({ error: "Cross-tenant access denied" });
    logger.error("Delete job error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getVersions = async (req, res) => {
  try {
    const versions = await jobService.getVersions(req.params.id);
    res.json(versions);
  } catch (err) {
    logger.error("Get versions error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.uploadResume = [
  uploadMiddleware.single("resume"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file or invalid type. Accepted: PDF, DOC, DOCX" });
      }
      const jobId = req.params.id;
      // Verify job exists
      const jobRow = await pool.query("SELECT id, company_id FROM jobs WHERE id = $1", [jobId]);
      if (jobRow.rows.length === 0) return res.status(404).json({ error: "Job not found" });
      const companyId = jobRow.rows[0].company_id;

      // Derive candidate name from original filename (e.g. "John_Doe_Resume.pdf" -> "John", "Doe")
      const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
      const parts = baseName.replace(/[_\-\.]/g, " ").split(/\s+/).filter(Boolean);
      // Filter out common resume keywords
      const skipWords = ["resume", "cv", "curriculum", "vitae", "testing", "test", "cover", "letter", "document"];
      const nameParts = parts.filter((p) => !skipWords.includes(p.toLowerCase()));
      const firstName = req.body.firstName || nameParts[0] || "Candidate";
      const lastName = req.body.lastName || (nameParts.length > 1 ? nameParts[1] : "");
      const email = req.body.email || `${firstName.toLowerCase()}.${(lastName || "unknown").toLowerCase().replace(/\s+/g, "")}@imported.candidate`;

      // Create or find candidate
      let candidateId;
      const existing = await pool.query("SELECT id FROM candidates WHERE email = $1", [email]);
      if (existing.rows.length > 0) {
        candidateId = existing.rows[0].id;
      } else {
        const insert = await pool.query(
          "INSERT INTO candidates (id, email, first_name, last_name, status) VALUES (gen_random_uuid(), $1, $2, $3, 'active') RETURNING id",
          [email, firstName, lastName]
        );
        candidateId = insert.rows[0].id;
      }

      // Save resume record
      const fileUrl = `/uploads/resumes/${req.file.filename}`;
      const resumeResult = await pool.query(
        "INSERT INTO candidate_resumes (id, candidate_id, file_url, file_name, file_size, mime_type) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id",
        [candidateId, fileUrl, req.file.originalname, req.file.size, req.file.mimetype]
      );
      const resumeId = resumeResult.rows[0].id;

      // Update candidate primary resume if needed
      await pool.query("UPDATE candidates SET resume_url = $1 WHERE id = $2 AND resume_url IS NULL", [fileUrl, candidateId]);

      // Create application (link candidate to job)
      const appExists = await pool.query(
        "SELECT id FROM applications WHERE candidate_id = $1 AND job_id = $2", [candidateId, jobId]
      );
      let applicationId;
      if (appExists.rows.length > 0) {
        applicationId = appExists.rows[0].id;
      } else {
        const appInsert = await pool.query(
          "INSERT INTO applications (id, candidate_id, job_id, status) VALUES (gen_random_uuid(), $1, $2, 'applied') RETURNING id",
          [candidateId, jobId]
        );
        applicationId = appInsert.rows[0].id;
      }

      // Fire off AI parsing (async, non-blocking)
      const aiUrl = process.env.AI_SERVICE_URL || "http://ai-services:8000";
      fetch(`${aiUrl}/resume/parse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId, candidateId, fileUrl, jobId }),
      }).catch((e) => logger.warn("Resume parse trigger failed (job import)", { error: e.message }));

      res.status(201).json({
        candidateId,
        applicationId,
        resumeId,
        fileName: req.file.originalname,
        candidateName: `${firstName} ${lastName}`.trim(),
        email,
      });
    } catch (err) {
      logger.error("Upload resume to job error", { error: err.message });
      res.status(500).json({ error: err.message || "Internal server error" });
    }
  },
];

exports.getHistory = async (req, res) => {
  try {
    const history = await jobService.getHistory(req.params.id);
    res.json(history);
  } catch (err) {
    logger.error("Get history error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};
