import { Router, Response, NextFunction } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
} from "../middleware/auth";
import { resumeParseQueue } from "../queues/resume-parse.queue";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";

const UPLOAD_DIR = path.join(__dirname, "../../uploads/resumes");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Allowed MIME types / extensions per field. CSV is capped much smaller than
// the resumes ZIP since it's just tabular candidate data.
const CSV_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
  "text/plain",
]);
const ZIP_MIME_TYPES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
]);
const CSV_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ZIP_MAX_BYTES = 50 * 1024 * 1024; // 50 MB

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `bulk-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: ZIP_MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === "csv") {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext !== ".csv" || !CSV_MIME_TYPES.has(file.mimetype)) {
        cb(new Error("csv field must be a .csv file"));
        return;
      }
      cb(null, true);
      return;
    }
    if (file.fieldname === "resumes") {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext !== ".zip" || !ZIP_MIME_TYPES.has(file.mimetype)) {
        cb(new Error("resumes field must be a .zip file"));
        return;
      }
      cb(null, true);
      return;
    }
    cb(new Error("Unexpected field"));
  },
});

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * Post-upload validation for the bulk candidates form:
 *  - the "resumes" file must actually be a ZIP (PK magic bytes)
 *  - the "csv" file must be within size limits and look like text, not a
 *    binary payload disguised with a .csv extension
 * Rejected files are deleted from disk.
 */
function validateBulkUpload(req: AuthRequest, res: Response, next: NextFunction): void {
  const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
  const csvFile = files?.csv?.[0];
  const zipFile = files?.resumes?.[0];

  const cleanup = () => {
    for (const f of [csvFile, zipFile]) {
      if (f) fs.unlink(f.path, () => {});
    }
  };

  try {
    if (csvFile) {
      if (csvFile.size > CSV_MAX_BYTES) {
        cleanup();
        res.status(400).json({ error: "csv file exceeds 5MB limit" });
        return;
      }
      const buf = Buffer.alloc(4);
      const fd = fs.openSync(csvFile.path, "r");
      fs.readSync(fd, buf, 0, 4, 0);
      fs.closeSync(fd);
      if (buf.equals(ZIP_MAGIC) || buf[0] === 0x00) {
        cleanup();
        logger.warn("bulk-candidates: csv field rejected — binary content", { name: csvFile.originalname });
        res.status(400).json({ error: "csv field does not look like a text/CSV file" });
        return;
      }
    }

    if (zipFile) {
      const buf = Buffer.alloc(4);
      const fd = fs.openSync(zipFile.path, "r");
      fs.readSync(fd, buf, 0, 4, 0);
      fs.closeSync(fd);
      if (!buf.equals(ZIP_MAGIC)) {
        cleanup();
        logger.warn("bulk-candidates: resumes field rejected — not a ZIP", { name: zipFile.originalname });
        res.status(400).json({ error: "resumes field does not match ZIP file signature" });
        return;
      }
    }

    next();
  } catch (err) {
    cleanup();
    logger.error("bulk-candidates: file validation error", { error: (err as Error).message });
    res.status(500).json({ error: "File validation failed" });
  }
}

export const bulkCandidatesRouter = Router();

bulkCandidatesRouter.use(authenticate);

interface CandidateRecord {
  firstName: string;
  lastName?: string;
  email: string;
  phone?: string;
  resumeFilename?: string;
}

/**
 * POST /candidates/bulk
 * Request body: jobId
 * Files: csv (candidate data), resumes (zip file)
 * CSV format: firstName, lastName, email, phone, resumeFilename
 */
bulkCandidatesRouter.post(
  "/",
  requirePermission("edit_candidate"),
  upload.fields([
    { name: "csv", maxCount: 1 },
    { name: "resumes", maxCount: 1 },
  ]),
  validateBulkUpload,
  async (req: AuthRequest, res: Response) => {
    try {
      const { jobId } = req.body as { jobId: string };
      const files = req.files as { [fieldname: string]: Express.Multer.File[] };

      if (!jobId) {
        res.status(400).json({ error: "jobId is required" });
        return;
      }
      if (!files.csv || !files.resumes) {
        res.status(400).json({ error: "Both csv and resumes (zip) files are required" });
        return;
      }

      const companyId = req.user!.companyId;
      const csvFile = files.csv[0];
      const zipFile = files.resumes[0];

      // 1. Verify job
      const { rows: jobRows } = await db.query(
        "SELECT id FROM jobs WHERE id = $1 AND company_id = $2",
        [jobId, companyId]
      );
      if (!jobRows.length) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      // 2. Parse CSV
      const csvContent = fs.readFileSync(csvFile.path, "utf-8");
      const records = parse(csvContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      }) as CandidateRecord[];


      // 3. Extract ZIP to memory
      const zip = new AdmZip(zipFile.path);
      const zipEntries = zip.getEntries();
      const zipMap = new Map<string, AdmZip.IZipEntry>();
      zipEntries.forEach((entry) => {
        if (!entry.isDirectory) {
          zipMap.set(entry.name.toLowerCase(), entry);
        }
      });

      const results = {
        total: records.length,
        success: 0,
        failed: 0,
        errors: [] as string[],
      };

      // 4. Process records
      for (const record of records) {
        try {
          const { firstName, lastName, email, phone, resumeFilename } = record;

          if (!firstName || !email) {
            results.failed++;
            results.errors.push(`Missing firstName/email for: ${JSON.stringify(record)}`);
            continue;
          }

          // Upsert candidate
          const { rows: candRows } = await db.query(
            `INSERT INTO candidates (first_name, last_name, email, phone)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (email) DO UPDATE
               SET first_name = EXCLUDED.first_name,
                   last_name = EXCLUDED.last_name,
                   phone = COALESCE(EXCLUDED.phone, candidates.phone),
                   updated_at = NOW()
             RETURNING id`,
            [firstName, lastName || "", email, phone || null]
          );
          const candidateId = candRows[0].id;

          // Create application
          const { rows: appRows } = await db.query(
            `INSERT INTO applications (candidate_id, job_id, status, source)
             VALUES ($1, $2, 'applied', 'bulk')
             ON CONFLICT (candidate_id, job_id) DO UPDATE SET updated_at = NOW()
             RETURNING id`,
            [candidateId, jobId]
          );
          const applicationId = appRows[0].id;

          // Pipeline entry
          const { rows: stageRows } = await db.query(
            `SELECT id FROM pipeline_stages WHERE company_id = $1 AND name = 'applied' ORDER BY position LIMIT 1`,
            [companyId]
          );
          if (stageRows.length) {
            await db.query(
              `INSERT INTO candidate_pipeline (application_id, stage_id)
               VALUES ($1, $2)
               ON CONFLICT (application_id) DO NOTHING`,
              [applicationId, stageRows[0].id]
            );
          }

          // Resume matching
          if (resumeFilename) {
            const entry = zipMap.get(resumeFilename.toLowerCase());
            if (entry) {
              const fileExt = path.extname(resumeFilename);
              const newFilename = `${crypto.randomUUID()}${fileExt}`;
              const filePath = path.join(UPLOAD_DIR, newFilename);
              const fileUrl = `/uploads/resumes/${newFilename}`;

              fs.writeFileSync(filePath, entry.getData());

              const { rows: resRows } = await db.query(
                `INSERT INTO candidate_resumes (candidate_id, file_url, file_name, file_size, mime_type, is_primary)
                 VALUES ($1, $2, $3, $4, $5, TRUE)
                 RETURNING id`,
                [candidateId, fileUrl, resumeFilename, entry.header.size, "application/pdf", true]
              );

              await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [fileUrl, candidateId]);

              await resumeParseQueue.add("parse", {
                resumeId: resRows[0].id,
                candidateId,
                fileUrl,
                jobId,
                applicationId,
              });
            } else {
              results.errors.push(`Resume file not found in ZIP: ${resumeFilename} for ${email}`);
            }
          }

          results.success++;
        } catch (err: any) {
          results.failed++;
          results.errors.push(`Error processing ${record.email}: ${err.message}`);
        }
      }

      // Cleanup uploads
      fs.unlinkSync(csvFile.path);
      fs.unlinkSync(zipFile.path);

      res.status(200).json(results);
    } catch (err) {
      logger.error("Bulk upload error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// Handle multer errors (file size limit, fileFilter rejections) with JSON
// instead of falling through to the default HTML error page.
bulkCandidatesRouter.use(
  (err: Error, _req: AuthRequest, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (err) {
      res.status(400).json({ error: err.message || "Invalid upload" });
      return;
    }
    next();
  }
);
