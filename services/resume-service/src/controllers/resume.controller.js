const path = require("path");
const fs = require("fs");
const storageService = require("../services/storage.service");
const { createLogger } = require("/app/shared/utils/logger");
const { publish } = require("/app/shared/events/eventBus");
const multer = require("multer");
const crypto = require("crypto");
const axios = require("axios");
const FormData = require("form-data");

const logger = createLogger("resume-controller");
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

exports.upload = [
  uploadMiddleware.single("resume"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded or invalid file type (pdf/doc/docx)" });
      }
      const candidateId = req.params.candidateId;
      const exists = await storageService.candidateExists(candidateId);
      if (!exists) return res.status(404).json({ error: "Candidate not found" });

      const fileUrl = `/uploads/resumes/${req.file.filename}`;
      const resume = await storageService.saveResume({
        candidateId,
        fileUrl,
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype,
      });

      // Emit event for parsing service
      await publish("resume.uploaded", {
        resumeId: resume.id,
        candidateId,
        fileUrl,
      }).catch((e) => logger.warn("Event publish failed", { error: e.message }));

      res.status(201).json(resume);
    } catch (err) {
      logger.error("Upload resume error", { error: err.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
];

exports.listByCandidate = async (req, res) => {
  try {
    const resumes = await storageService.listByCandidateId(req.params.candidateId);
    res.json(resumes);
  } catch (err) {
    logger.error("List resumes error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.getById = async (req, res) => {
  try {
    const resume = await storageService.getById(req.params.id);
    if (!resume) return res.status(404).json({ error: "Resume not found" });
    res.json(resume);
  } catch (err) {
    logger.error("Get resume error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.download = async (req, res) => {
  try {
    const resume = await storageService.getById(req.params.id);
    if (!resume) return res.status(404).json({ error: "Resume not found" });

    const filePath = path.join(__dirname, "../..", resume.file_url);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "File not found on disk" });
    res.download(filePath, resume.file_name);
  } catch (err) {
    logger.error("Download resume error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.remove = async (req, res) => {
  try {
    const resume = await storageService.getById(req.params.id);
    if (!resume) return res.status(404).json({ error: "Resume not found" });

    // Delete file from disk
    const filePath = path.join(__dirname, "../..", resume.file_url);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    await storageService.remove(req.params.id);
    res.json({ message: "Resume deleted" });
  } catch (err) {
    logger.error("Delete resume error", { error: err.message });
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.convertAsPdf = async (req, res) => {
  try {
    const resume = await storageService.getById(req.params.id);
    if (!resume) return res.status(404).json({ error: "Resume not found" });

    const filePath = path.join(UPLOAD_DIR, path.basename(resume.file_url));
    if (!fs.existsSync(filePath)) {
      logger.error(`File not found on disk: ${filePath}`, { 
        originalUrl: resume.file_url,
        uploadDir: UPLOAD_DIR 
      });
      return res.status(404).json({ error: "File not found on disk" });
    }

    // If already PDF, just stream it
    if (resume.mime_type === "application/pdf") {
      res.setHeader("Content-Type", "application/pdf");
      return fs.createReadStream(filePath).pipe(res);
    }

    // Otherwise, convert using Gotenberg
    const CONVERTER_URL = process.env.CONVERTER_URL || "http://converter:3000";
    const form = new FormData();
    form.append("files", fs.createReadStream(filePath), {
      filename: resume.file_name,
      contentType: resume.mime_type,
    });

    logger.info(`Converting DOCX to PDF via Gotenberg: ${resume.file_name}`);

    const response = await axios.post(`${CONVERTER_URL}/forms/libreoffice/convert`, form, {
      headers: {
        ...form.getHeaders(),
      },
      responseType: "stream",
      timeout: 15000, // 15s timeout for conversion
    });

    res.setHeader("Content-Type", "application/pdf");
    response.data.pipe(res);
  } catch (err) {
    logger.error("PDF conversion error", { 
      error: err.message, 
      stack: err.stack,
      details: err.response?.data ? "Gotenberg error" : "Connection error" 
    });
    res.status(500).json({ error: "Failed to convert document to PDF" });
  }
};
