import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import {
  authenticate,
  AuthRequest,
  requirePermission,
  requireAnyPermission,
} from "../middleware/auth";
import { validateFileMagicBytes } from "../middleware/fileValidation";
import { resumeParseQueue } from "../queues/resume-parse.queue";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { redis } from "../redis";

// Ensure upload directory exists
const UPLOAD_DIR = path.join(__dirname, "../../uploads/resumes");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    cb(null, allowed.includes(file.mimetype));
  },
});

export const candidatesRouter = Router();

candidatesRouter.use(authenticate);

// ───────── POST /candidates — recruiter manually adds a candidate to a job ─────────
candidatesRouter.post(
  "/",
  requirePermission("edit_candidate"),
  upload.single("resume"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { firstName, lastName, email, phone, jobId } = req.body as Record<string, string>;
      if (!firstName?.trim() || !email?.trim()) {
        res.status(400).json({ error: "firstName and email are required" });
        return;
      }
      if (!jobId) {
        res.status(400).json({ error: "jobId is required" });
        return;
      }

      const companyId = req.user!.companyId;

      // Verify job belongs to company
      const { rows: jobRows } = await db.query(
        `SELECT id FROM jobs WHERE id = $1 AND company_id = $2`,
        [jobId, companyId]
      );
      if (!jobRows.length) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      // Upsert candidate by email
      const { rows: candRows } = await db.query(
        `INSERT INTO candidates (first_name, last_name, email, phone)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
           SET first_name = EXCLUDED.first_name,
               last_name  = EXCLUDED.last_name,
               phone      = COALESCE(EXCLUDED.phone, candidates.phone),
               updated_at = NOW()
         RETURNING *`,
        [firstName.trim(), lastName?.trim() || "", email.trim(), phone?.trim() || null]
      );
      const candidate = candRows[0];

      // Create application if none exists for this job
      const { rows: appRows } = await db.query(
        `INSERT INTO applications (candidate_id, job_id, status, source)
         VALUES ($1, $2, 'applied', 'manual')
         ON CONFLICT (candidate_id, job_id) DO UPDATE SET updated_at = NOW()
         RETURNING *`,
        [candidate.id, jobId]
      );
      const application = appRows[0];

      // Ensure pipeline entry exists — place in "applied" stage for this company
      const { rows: stageRows } = await db.query(
        `SELECT id FROM pipeline_stages WHERE company_id = $1 AND name = 'applied' ORDER BY position LIMIT 1`,
        [companyId]
      );
      if (stageRows.length) {
        await db.query(
          `INSERT INTO candidate_pipeline (application_id, stage_id)
           VALUES ($1, $2)
           ON CONFLICT (application_id) DO NOTHING`,
          [application.id, stageRows[0].id]
        );
      }

      // If resume attached — save + enqueue parse+score
      let resumeRow = null;
      if (req.file) {
        const fileUrl = `/uploads/resumes/${req.file.filename}`;
        const { rows: resumeRows } = await db.query(
          `INSERT INTO candidate_resumes (candidate_id, file_url, file_name, file_size, mime_type, is_primary)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           ON CONFLICT DO NOTHING
           RETURNING *`,
          [candidate.id, fileUrl, req.file.originalname, req.file.size, req.file.mimetype]
        );
        resumeRow = resumeRows[0] ?? null;

        if (resumeRow) {
          await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [fileUrl, candidate.id]);
          await resumeParseQueue.add("parse", {
            resumeId: resumeRow.id,
            candidateId: candidate.id,
            fileUrl,
            jobId,
            applicationId: application.id,
          });
        }
      }

      res.status(201).json({
        candidate: { id: candidate.id, firstName: candidate.first_name, lastName: candidate.last_name, email: candidate.email },
        applicationId: application.id,
        resumeQueued: !!resumeRow,
      });
    } catch (err) {
      logger.error("Create candidate error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates — list candidates (recruiter / admin view) ─────────
candidatesRouter.get(
  "/",
  requirePermission("view_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { status, page = "1", limit = "20", jobId } = req.query as Record<string, string>;
      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
      const offset = (pageNum - 1) * limitNum;

      // Build params in order: lateral filter → outer filters → limit → offset
      const params: any[] = [];
      let idx = 1;

      // Lateral subquery filter (must be first param since it appears first in SQL)
      let lateralWhere = "";
      const isAdmin = req.user!.roles.includes("admin");
      if (jobId) {
        lateralWhere = `WHERE ap.job_id = $${idx++}`;
        params.push(jobId);
      } else if (!isAdmin && req.user!.companyId) {
        lateralWhere = `WHERE j.company_id = $${idx++}`;
        params.push(req.user!.companyId);
      }

      // Outer WHERE conditions
      const conditions: string[] = [];
      if (!isAdmin && req.user!.companyId) {
        conditions.push(`EXISTS (
          SELECT 1 FROM applications ap
          JOIN jobs j ON j.id = ap.job_id
          WHERE ap.candidate_id = c.id AND j.company_id = $${idx++}
        )`);
        params.push(req.user!.companyId);
      }
      if (jobId) {
        conditions.push(`a_latest.job_id = $${idx++}`);
        params.push(jobId);
      }
      if (status) {
        conditions.push(`a_latest.status = $${idx++}`);
        params.push(status);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      params.push(limitNum, offset);

      const { rows } = await db.query(
        `SELECT c.id, c.first_name, c.last_name, c.email, c.phone,
                a_latest.status, a_latest.job_title, a_latest.applied_at, a_latest.job_id,
                cjs.overall_score, cjs.shortlisted,
                (SELECT COALESCE(cfe.override_recommendation, cfe.recommendation)
                   FROM candidate_final_evaluations cfe
                   WHERE cfe.candidate_id = c.id AND cfe.job_id = a_latest.job_id
                   ORDER BY cfe.created_at DESC LIMIT 1) AS recommendation,
                cr.rank,
                iv.status AS iv_status,
                (EXISTS (SELECT 1 FROM candidate_resumes r WHERE r.candidate_id = c.id AND r.is_primary = TRUE)) AS has_resume
         FROM candidates c
         LEFT JOIN LATERAL (
           SELECT ap.status, j.title AS job_title, ap.applied_at, ap.job_id
           FROM applications ap
           JOIN jobs j ON j.id = ap.job_id
           WHERE ap.candidate_id = c.id ${lateralWhere ? "AND " + lateralWhere.replace(/^WHERE /, "") : ""}
           ORDER BY ap.applied_at DESC
           LIMIT 1
         ) a_latest ON TRUE
         LEFT JOIN candidate_job_scores cjs ON cjs.candidate_id = c.id AND cjs.job_id = a_latest.job_id
         LEFT JOIN candidate_rankings cr ON cr.candidate_id = c.id AND cr.job_id = a_latest.job_id
         LEFT JOIN ai_interview_invitations iv ON iv.candidate_id = c.id AND iv.job_id = a_latest.job_id
         ${where}
         ORDER BY c.created_at DESC
         LIMIT $${idx++} OFFSET $${idx++}`,
        params
      );

      res.json(
        rows.map((c: any) => ({
          id: c.id,
          firstName: c.first_name,
          lastName: c.last_name,
          email: c.email,
          phone: c.phone,
          status: c.status ?? "new",
          appliedJob: c.job_title,
          appliedAt: c.applied_at,
          matchScore: c.overall_score ? parseFloat(c.overall_score) : null,
          rank: c.rank ? parseInt(c.rank) : null,
          shortlisted: c.shortlisted ?? false,
          recommendation: c.recommendation ?? "review",
          invitationStatus: c.iv_status,
          hasResume: c.has_resume === true,
        }))
      );
    } catch (err) {
      logger.error("List candidates error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates/submitted — agency: candidates I submitted ─────────
candidatesRouter.get(
  "/submitted",
  requirePermission("manage_agency_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      // Agency candidates: applications where metadata tracks the submitter
      // For now return candidates associated with the agency user via audit
      const { rows } = await db.query(
        `SELECT c.id, CONCAT(c.first_name, ' ', c.last_name) AS name, c.email,
                j.title AS job_title, ap.applied_at AS submitted_at, ap.status
         FROM applications ap
         JOIN candidates c ON c.id = ap.candidate_id
         JOIN jobs j ON j.id = ap.job_id
         JOIN agency_job_assignments aja ON aja.job_id = j.id AND aja.agency_user_id = $1
         ORDER BY ap.applied_at DESC`,
        [req.user!.userId]
      );

      res.json(
        rows.map((r: any) => ({
          id: r.id,
          name: r.name,
          email: r.email,
          jobTitle: r.job_title,
          submittedAt: r.submitted_at,
          status: r.status,
        }))
      );
    } catch (err) {
      logger.error("List submitted candidates error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates/search/skills — skill autocomplete for search ─────────
candidatesRouter.get(
  "/search/skills",
  requireAnyPermission("search_candidates", "view_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { q } = req.query as Record<string, string>;
      const { rows } = q
        ? await db.query(
            `SELECT DISTINCT s.name FROM skills s
             JOIN candidate_skills cs ON cs.skill_id = s.id
             WHERE s.name ILIKE $1
             ORDER BY s.name LIMIT 50`,
            [`%${q.trim()}%`]
          )
        : await db.query(
            `SELECT s.name, COUNT(cs.candidate_id) AS cnt
             FROM skills s JOIN candidate_skills cs ON cs.skill_id = s.id
             GROUP BY s.name ORDER BY cnt DESC LIMIT 50`
          );
      res.json(rows.map((r: any) => r.name));
    } catch (err) {
      logger.error("Search skills autocomplete error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates/search/locations — location autocomplete ─────────
candidatesRouter.get(
  "/search/locations",
  requireAnyPermission("search_candidates", "view_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { q } = req.query as Record<string, string>;
      const { rows } = q
        ? await db.query(
            `SELECT DISTINCT location FROM candidates
             WHERE location IS NOT NULL AND location ILIKE $1
             ORDER BY location LIMIT 30`,
            [`%${q.trim()}%`]
          )
        : await db.query(
            `SELECT location, COUNT(*) AS cnt FROM candidates
             WHERE location IS NOT NULL AND location != ''
             GROUP BY location ORDER BY cnt DESC LIMIT 30`
          );
      res.json(rows.map((r: any) => r.location));
    } catch (err) {
      logger.error("Search locations autocomplete error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates/search — advanced candidate search ─────────
candidatesRouter.get(
  "/search",
  requireAnyPermission("search_candidates", "view_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        q,                  // free-text query (FTS)
        skills,             // comma-separated skill names
        minExperience,      // minimum years of experience
        maxExperience,      // maximum years of experience
        location,           // location filter (partial match)
        education,          // degree or institution keyword
        minSalary,          // minimum expected salary
        maxSalary,          // maximum expected salary
        status,             // candidate status filter
        page = "1",
        limit = "20",
        sort = "relevance", // relevance | name | experience | recent
      } = req.query as Record<string, string>;

      const pageNum = Math.max(1, parseInt(page));
      const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
      const offset = (pageNum - 1) * limitNum;

      const conditions: string[] = [];
      const params: any[] = [];
      let idx = 1;

      // Company-scoped: non-admin only see candidates who applied to their company's jobs
      if (!req.user!.roles.includes("admin") && req.user!.companyId) {
        conditions.push(`EXISTS (
          SELECT 1 FROM applications ap
          JOIN jobs j ON j.id = ap.job_id
          WHERE ap.candidate_id = c.id AND j.company_id = $${idx++}
        )`);
        params.push(req.user!.companyId);
      }

      // Full-text search on candidate fields
      let rankSelect = "0 AS rank";
      if (q && q.trim()) {
        const tsQuery = q.trim().split(/\s+/).map(w => w.replace(/[^\w]/g, "")).filter(Boolean).join(" & ");
        if (tsQuery) {
          conditions.push(`c.search_vector @@ to_tsquery('english', $${idx})`);
          rankSelect = `ts_rank(c.search_vector, to_tsquery('english', $${idx})) AS rank`;
          params.push(tsQuery);
          idx++;
        }
      }

      // Skills filter: candidates who have ALL specified skills
      if (skills && skills.trim()) {
        const skillList = skills.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
        if (skillList.length > 0) {
          conditions.push(`(
            SELECT COUNT(DISTINCT s.name) FROM candidate_skills cs
            JOIN skills s ON s.id = cs.skill_id
            WHERE cs.candidate_id = c.id
              AND s.name ILIKE ANY($${idx++})
          ) >= $${idx++}`);
          params.push(skillList.map(s => `%${s}%`));
          params.push(skillList.length);
        }
      }

      // Experience range filter (from candidate_profiles)
      if (minExperience) {
        conditions.push(`cp.years_experience >= $${idx++}`);
        params.push(parseFloat(minExperience));
      }
      if (maxExperience) {
        conditions.push(`cp.years_experience <= $${idx++}`);
        params.push(parseFloat(maxExperience));
      }

      // Location filter (partial match on candidate.location)
      if (location && location.trim()) {
        conditions.push(`c.location ILIKE $${idx++}`);
        params.push(`%${location.trim()}%`);
      }

      // Education filter (degree or institution keyword)
      if (education && education.trim()) {
        conditions.push(`EXISTS (
          SELECT 1 FROM candidate_education ce
          WHERE ce.candidate_id = c.id
            AND (ce.degree ILIKE $${idx} OR ce.institution ILIKE $${idx} OR ce.field_of_study ILIKE $${idx})
        )`);
        params.push(`%${education.trim()}%`);
        idx++;
      }

      // Salary expectation range
      if (minSalary) {
        conditions.push(`cp.expected_salary >= $${idx++}`);
        params.push(parseFloat(minSalary));
      }
      if (maxSalary) {
        conditions.push(`cp.expected_salary <= $${idx++}`);
        params.push(parseFloat(maxSalary));
      }

      // Status filter
      if (status) {
        conditions.push(`c.status = $${idx++}`);
        params.push(status);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

      // Sort order
      let orderBy: string;
      switch (sort) {
        case "name":
          orderBy = "c.first_name ASC, c.last_name ASC";
          break;
        case "experience":
          orderBy = "cp.years_experience DESC NULLS LAST";
          break;
        case "recent":
          orderBy = "c.created_at DESC";
          break;
        case "relevance":
        default:
          orderBy = q ? "rank DESC, c.created_at DESC" : "c.created_at DESC";
          break;
      }

      // Count query
      const countQuery = `
        SELECT COUNT(DISTINCT c.id) AS total
        FROM candidates c
        LEFT JOIN candidate_profiles cp ON cp.candidate_id = c.id
        ${where}`;
      const { rows: countRows } = await db.query(countQuery, params);
      const total = parseInt(countRows[0].total);

      // Main search query
      params.push(limitNum);
      params.push(offset);
      const finalQuery = `
        SELECT
          c.id, c.first_name, c.last_name, c.email, c.phone,
          c.headline, c.location, c.status, c.created_at,
          cp.years_experience, cp.current_role, cp.current_company, cp.expected_salary,
          ${rankSelect},
          (
            SELECT ARRAY_AGG(s.name ORDER BY s.name)
            FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
            WHERE cs.candidate_id = c.id
          ) AS skills,
          (
            SELECT ce.degree || ' - ' || ce.institution
            FROM candidate_education ce
            WHERE ce.candidate_id = c.id
            ORDER BY ce.end_date DESC NULLS FIRST
            LIMIT 1
          ) AS latest_education
        FROM candidates c
        LEFT JOIN candidate_profiles cp ON cp.candidate_id = c.id
        ${where}
        ORDER BY ${orderBy}
        LIMIT $${idx++} OFFSET $${idx++}`;

      const { rows } = await db.query(finalQuery, params);

      res.json({
        candidates: rows.map((r: any) => ({
          id: r.id,
          firstName: r.first_name,
          lastName: r.last_name,
          email: r.email,
          phone: r.phone,
          headline: r.headline,
          location: r.location,
          status: r.status,
          yearsExperience: r.years_experience ? parseFloat(r.years_experience) : null,
          currentRole: r.current_role,
          currentCompany: r.current_company,
          expectedSalary: r.expected_salary ? parseFloat(r.expected_salary) : null,
          skills: r.skills || [],
          latestEducation: r.latest_education,
          relevance: r.rank ? parseFloat(r.rank) : 0,
          createdAt: r.created_at,
        })),
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      });
    } catch (err) {
      logger.error("Search candidates error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidates/:id — full candidate profile ─────────
candidatesRouter.get(
  "/:id",
  requirePermission("view_candidates"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT c.id, c.email, c.phone, c.first_name, c.last_name,
                c.resume_url, c.status, c.headline, c.summary,
                c.location, c.linkedin_url, c.created_at
         FROM candidates c WHERE c.id = $1`,
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ error: "Candidate not found" });
        return;
      }

      const candidate = rows[0];

      // Skills
      const { rows: skills } = await db.query(
        `SELECT s.id, s.name, cs.years, cs.source
         FROM candidate_skills cs
         JOIN skills s ON s.id = cs.skill_id
         WHERE cs.candidate_id = $1`,
        [req.params.id]
      );

      // Experience
      const { rows: experience } = await db.query(
        `SELECT * FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC`,
        [req.params.id]
      );

      // Education
      const { rows: education } = await db.query(
        `SELECT * FROM candidate_education WHERE candidate_id = $1 ORDER BY start_date DESC`,
        [req.params.id]
      );

      // Resumes
      const { rows: resumes } = await db.query(
        `SELECT id, file_name, file_url, mime_type, file_size, is_primary, uploaded_at
         FROM candidate_resumes WHERE candidate_id = $1 ORDER BY uploaded_at DESC`,
        [req.params.id]
      );

      // Certifications
      const { rows: certifications } = await db.query(
        `SELECT id, name, issuer, issued_date, expiry_date, credential_url
         FROM candidate_certifications WHERE candidate_id = $1 ORDER BY issued_date DESC NULLS LAST`,
        [req.params.id]
      );

      // Parsed profile
      const { rows: profileRows } = await db.query(
        `SELECT summary, years_experience, current_company, "current_role"
         FROM candidate_profiles WHERE candidate_id = $1`,
        [req.params.id]
      );

      // Applications with job title and score
      const { rows: applications } = await db.query(
        `SELECT a.id AS application_id, a.job_id, a.status AS application_status,
                a.applied_at, j.title AS job_title,
                cjs.overall_score, cjs.education_score, cjs.semantic_score,
                cjs.score_breakdown AS dimension_scores, cjs.score_breakdown, cjs.scored_by, cjs.scored_at
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         LEFT JOIN candidate_job_scores cjs ON cjs.candidate_id = a.candidate_id AND cjs.job_id = a.job_id
         WHERE a.candidate_id = $1
         ORDER BY a.applied_at DESC`,
        [req.params.id]
      );

      res.json({
        ...candidate,
        skills,
        experience,
        education,
        resumes,
        certifications,
        parsedProfile: profileRows[0] || null,
        applications,
      });
    } catch (err) {
      logger.error("Get candidate error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /candidates/:id — update candidate profile ─────────
candidatesRouter.patch(
  "/:id",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { firstName, lastName, email, phone, headline, summary, location, linkedinUrl, status } = req.body;

      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (firstName !== undefined) { setClauses.push(`first_name = $${idx++}`); params.push(firstName); }
      if (lastName !== undefined) { setClauses.push(`last_name = $${idx++}`); params.push(lastName); }
      if (email !== undefined) { setClauses.push(`email = $${idx++}`); params.push(email); }
      if (phone !== undefined) { setClauses.push(`phone = $${idx++}`); params.push(phone); }
      if (headline !== undefined) { setClauses.push(`headline = $${idx++}`); params.push(headline); }
      if (summary !== undefined) { setClauses.push(`summary = $${idx++}`); params.push(summary); }
      if (location !== undefined) { setClauses.push(`location = $${idx++}`); params.push(location); }
      if (linkedinUrl !== undefined) { setClauses.push(`linkedin_url = $${idx++}`); params.push(linkedinUrl); }
      if (status !== undefined) { setClauses.push(`status = $${idx++}`); params.push(status); }

      params.push(req.params.id);

      const { rows } = await db.query(
        `UPDATE candidates SET ${setClauses.join(", ")} WHERE id = $${idx} RETURNING *`,
        params
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Candidate not found" });
        return;
      }

      res.json(rows[0]);
    } catch (err) {
      logger.error("Update candidate error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidates/:id/resumes — upload resume ─────────
candidatesRouter.post(
  "/:id/resumes",
  requirePermission("edit_candidate"),
  upload.single("resume"),
  validateFileMagicBytes,  // verify magic bytes AFTER multer writes file to disk
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No file uploaded or invalid file type (pdf/doc/docx)" });
        return;
      }

      // Check candidate exists
      const { rows: cRows } = await db.query("SELECT id FROM candidates WHERE id = $1", [req.params.id]);
      if (cRows.length === 0) {
        res.status(404).json({ error: "Candidate not found" });
        return;
      }

      const fileUrl = `/uploads/resumes/${req.file.filename}`;

      // If first resume, mark as primary
      const { rows: existingResumes } = await db.query(
        "SELECT id FROM candidate_resumes WHERE candidate_id = $1",
        [req.params.id]
      );
      const isPrimary = existingResumes.length === 0;

      const { rows } = await db.query(
        `INSERT INTO candidate_resumes (candidate_id, file_url, file_name, file_size, mime_type, is_primary)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [req.params.id, fileUrl, req.file.originalname, req.file.size, req.file.mimetype, isPrimary]
      );

      // Update legacy resume_url on candidate
      if (isPrimary) {
        await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [fileUrl, req.params.id]);
      }

      // Enqueue AI parsing — BullMQ handles retries with exponential backoff
      await resumeParseQueue.add("parse", {
        resumeId: rows[0].id,
        candidateId: req.params.id,
        fileUrl,
      });

      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Upload resume error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── DELETE /candidates/:id/resumes/:resumeId — delete a resume ─────────
candidatesRouter.delete(
  "/:id/resumes/:resumeId",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id: candidateId, resumeId } = req.params;

      // Fetch resume row
      const { rows } = await db.query(
        "SELECT * FROM candidate_resumes WHERE id = $1 AND candidate_id = $2",
        [resumeId, candidateId]
      );
      if (rows.length === 0) {
        res.status(404).json({ error: "Resume not found" });
        return;
      }

      const resume = rows[0];

      // Delete physical file
      const filePath = path.join(__dirname, "../../", resume.file_url);
      try {
        await fs.promises.unlink(filePath);
      } catch {
        // File may already be gone — continue
      }

      // Delete DB record
      await db.query("DELETE FROM candidate_resumes WHERE id = $1", [resumeId]);

      // If deleted resume was primary, promote the next newest as primary
      if (resume.is_primary) {
        const { rows: remaining } = await db.query(
          "SELECT id, file_url FROM candidate_resumes WHERE candidate_id = $1 ORDER BY uploaded_at DESC LIMIT 1",
          [candidateId]
        );
        if (remaining.length > 0) {
          await db.query("UPDATE candidate_resumes SET is_primary = TRUE WHERE id = $1", [remaining[0].id]);
          await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [remaining[0].file_url, candidateId]);
        } else {
          await db.query("UPDATE candidates SET resume_url = NULL WHERE id = $1", [candidateId]);
        }
      }

      res.json({ success: true });
    } catch (err) {
      logger.error("Delete resume error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /candidates/:id/resumes/:resumeId/set-primary — set as primary ─────────
candidatesRouter.put(
  "/:id/resumes/:resumeId/set-primary",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id: candidateId, resumeId } = req.params;

      const { rows } = await db.query(
        "SELECT * FROM candidate_resumes WHERE id = $1 AND candidate_id = $2",
        [resumeId, candidateId]
      );
      if (rows.length === 0) {
        res.status(404).json({ error: "Resume not found" });
        return;
      }

      await db.query("UPDATE candidate_resumes SET is_primary = FALSE WHERE candidate_id = $1", [candidateId]);
      await db.query("UPDATE candidate_resumes SET is_primary = TRUE WHERE id = $1", [resumeId]);
      await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [rows[0].file_url, candidateId]);

      res.json({ success: true });
    } catch (err) {
      logger.error("Set primary resume error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PUT /candidates/:id/skills — set candidate skills ─────────
candidatesRouter.put(
  "/:id/skills",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { skills } = req.body as { skills: { name: string; years?: number }[] };
      if (!Array.isArray(skills)) {
        res.status(400).json({ error: "skills must be an array" });
        return;
      }

      const client = await db.connect();
      try {
        await client.query("BEGIN");

        await client.query("DELETE FROM candidate_skills WHERE candidate_id = $1 AND source = 'manual'", [req.params.id]);

        for (const s of skills) {
          const trimmed = s.name.trim().toLowerCase();
          if (!trimmed) continue;
          const { rows } = await client.query(
            `INSERT INTO skills (name) VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
             RETURNING id`,
            [trimmed]
          );
          await client.query(
            `INSERT INTO candidate_skills (candidate_id, skill_id, years, source)
             VALUES ($1, $2, $3, 'manual')
             ON CONFLICT (candidate_id, skill_id) DO UPDATE SET years = $3, source = 'manual'`,
            [req.params.id, rows[0].id, s.years ?? null]
          );
        }

        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }

      const { rows: updated } = await db.query(
        `SELECT s.id, s.name, cs.years, cs.source
         FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
         WHERE cs.candidate_id = $1`,
        [req.params.id]
      );
      res.json(updated);
    } catch (err) {
      logger.error("Set candidate skills error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidates/:id/experience — add experience ─────────
candidatesRouter.post(
  "/:id/experience",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { companyName, title, startDate, endDate, description } = req.body;
      if (!companyName || !title) {
        res.status(400).json({ error: "companyName and title are required" });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO candidate_experience (candidate_id, company_name, title, start_date, end_date, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [req.params.id, companyName, title, startDate || null, endDate || null, description || null]
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Add experience error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidates/:id/education — add education ─────────
candidatesRouter.post(
  "/:id/education",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { institution, degree, fieldOfStudy, startDate, endDate } = req.body;
      if (!institution) {
        res.status(400).json({ error: "institution is required" });
        return;
      }

      const { rows } = await db.query(
        `INSERT INTO candidate_education (candidate_id, institution, degree, field_of_study, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [req.params.id, institution, degree || null, fieldOfStudy || null, startDate || null, endDate || null]
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Add education error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
// ───────── POST /candidates/:id/reparse — manually trigger resume parsing ─────────
candidatesRouter.post(
  "/:id/reparse",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.params.id;

      // Find the primary resume for this candidate
      const { rows: resumeRows } = await db.query(
        "SELECT id, file_url FROM candidate_resumes WHERE candidate_id = $1 AND is_primary = TRUE LIMIT 1",
        [candidateId]
      );

      if (resumeRows.length === 0) {
        res.status(404).json({ error: "No primary resume found for this candidate" });
        return;
      }

      const resume = resumeRows[0];

      // Re-enqueue parsing job
      await resumeParseQueue.add("re-parse", {
        resumeId: resume.id,
        candidateId,
        fileUrl: resume.file_url,
      });

      logger.info("Manually triggered re-parse", { candidateId, resumeId: resume.id });
      res.json({ message: "Re-parse job enqueued successfully" });
    } catch (err) {
      logger.error("Re-parse error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidates/:id/jobs/:jobId/invite-ai — manual trigger ─────────
// Manually triggers the AI interview invitation workflow for a candidate.
candidatesRouter.post(
  "/:id/jobs/:jobId/invite-ai",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id: candidateId, jobId } = req.params;

      // Verify implementation/application exists
      const { rows: appRows } = await db.query(
        "SELECT id FROM applications WHERE candidate_id = $1 AND job_id = $2",
        [candidateId, jobId]
      );
      if (appRows.length === 0) {
        res.status(404).json({ error: "Application not found for this candidate and job" });
        return;
      }

      // Fetch latest overall score
      const { rows: scoreRows } = await db.query(
        "SELECT overall_score FROM candidate_job_scores WHERE candidate_id = $1 AND job_id = $2",
        [candidateId, jobId]
      );
      const overallScore = scoreRows.length > 0 ? parseFloat(scoreRows[0].overall_score) : 0;

      // Publish event to notification-service
      // We use a specific event 'candidate.manual_invite' to trigger the workflow
      const event = {
        candidateId,
        jobId,
        overallScore,
        shortlisted: true, // Manual invite implies they are shortlisted for this stage
        isManual: true,
      };

      await redis.publish("candidate.manual_invite", JSON.stringify(event));

      logger.info("Manually triggered AI interview invitation", { candidateId, jobId });
      res.json({ message: "Invitation workflow triggered successfully" });
    } catch (err) {
      logger.error("Manual invite error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidates/applications/:applicationId/approve ─────────
// Manual HR approval for a candidate in "pending_approval" stage.
candidatesRouter.post(
  "/applications/:applicationId/approve",
  requirePermission("edit_candidate"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { applicationId } = req.params;
      const adminId = req.user!.userId;

      // 1. Verify application exists and is in pending_approval
      const { rows: appRows } = await db.query(
        `SELECT a.id, a.candidate_id, a.job_id, ps.name as stage_name
         FROM applications a
         JOIN candidate_pipeline cp ON cp.application_id = a.id
         JOIN pipeline_stages ps ON ps.id = cp.stage_id
         WHERE a.id = $1`,
        [applicationId]
      );

      if (appRows.length === 0) {
        res.status(404).json({ error: "Application or pipeline entry not found" });
        return;
      }

      const app = appRows[0];
      if (app.stage_name !== "pending_approval") {
        res.status(400).json({ 
          error: "Candidate is not in pending_approval stage",
          currentStage: app.stage_name 
        });
        return;
      }

      // 2. Publish event to notification-service to handle the rest
      // (Moving stage, creating invitation, sending email)
      const event = {
        applicationId,
        adminId,
      };

      await redis.publish("candidate.approved", JSON.stringify(event));

      logger.info("Candidate approved by HR", { applicationId, adminId });
      res.json({ message: "Candidate approved and invitation workflow triggered" });
    } catch (err) {
      logger.error("Approve candidate error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
