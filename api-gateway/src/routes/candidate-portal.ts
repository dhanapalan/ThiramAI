import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import { authenticateCandidate, AuthRequest, signCandidateToken } from "../middleware/auth";
import { resumeParseQueue } from "../queues/resume-parse.queue";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";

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

export const candidatePortalRouter = Router();

// ───────── GET /candidate/interviews/invite/verify — public ─────────
// Verifies an AI interview invitation token and returns session context.
candidatePortalRouter.get(
  "/interviews/invite/verify",
  async (req: any, res: Response) => {
    try {
      const { token } = req.query;
      if (!token) {
        res.status(400).json({ error: "Token is required" });
        return;
      }

      const JWT_SECRET = process.env.JWT_SECRET!;
      // verify the token
      const decoded = (require("jsonwebtoken")).verify(token, JWT_SECRET) as any;
      if (decoded.type !== "ai_interview_invite") {
         res.status(401).json({ error: "Invalid token type" });
         return;
      }

      const candidateId = decoded.sub;
      const jobTitle = decoded.jobId; // actually jobTitle in the token as per workflow.ts

      // Fetch invitation details
      const { rows } = await db.query(
        `SELECT iv.room_id, iv.expires_at,
                c.first_name || ' ' || c.last_name AS candidate_name,
                j.title AS job_title,
                co.name AS company_name
         FROM ai_interview_invitations iv
         JOIN candidates c ON c.id = iv.candidate_id
         JOIN jobs j ON j.id = iv.job_id
         JOIN companies co ON co.id = j.company_id
         WHERE iv.candidate_id = $1 AND iv.invite_token = $2`,
        [candidateId, token]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Invitation not found or token mismatch" });
        return;
      }

      const inv = rows[0];
      if (new Date(inv.expires_at) < new Date()) {
        res.status(410).json({ error: "This invitation has expired." });
        return;
      }

      res.json({
        candidateId:   candidateId, // internal use
        candidateName: inv.candidate_name,
        jobTitle:      inv.job_title,
        companyName:   inv.company_name,
        roomId:        inv.room_id,
        expiresAt:     inv.expires_at,
        durationMins:  15, // fallback or from config
        accessToken:   signCandidateToken({ candidateId, email: decoded.email || "" })
      });

    } catch (err) {
      logger.error("Verify interview invite error", err);
      res.status(401).json({ error: "Invalid or expired invitation link." });
    }
  }
);


// ───────── POST /candidate/interviews/invite/respond — public ─────────
// Responds to an AI interview invitation (accept/reject).
candidatePortalRouter.post(
  "/interviews/invite/respond",
  async (req: any, res: Response) => {
    try {
      const { token, action, reason } = req.body;
      if (!token || !action) {
        res.status(400).json({ error: "Token and action are required" });
        return;
      }

      const JWT_SECRET = process.env.JWT_SECRET!;
      const decoded = (require("jsonwebtoken")).verify(token, JWT_SECRET) as any;
      if (decoded.type !== "ai_interview_invite") {
         res.status(401).json({ error: "Invalid token type" });
         return;
      }

      const candidateId = decoded.sub;

      if (action === "reject") {
        await db.query(
          `UPDATE ai_interview_invitations 
           SET status = 'rejected', updated_at = NOW() 
           WHERE candidate_id = $1 AND invite_token = $2`,
          [candidateId, token]
        );
        res.json({ status: "rejected" });
        return;
      }

      // If accept, we update status and maybe move pipeline if not already moved
      await db.query(
        `UPDATE ai_interview_invitations 
         SET status = 'accepted', updated_at = NOW() 
         WHERE candidate_id = $1 AND invite_token = $2`,
        [candidateId, token]
      );

      res.json({ status: "accepted" });

    } catch (err) {
      logger.error("Respond interview invite error", err);
      res.status(401).json({ error: "Invalid or expired invitation link." });
    }
  }
);

// ───────── GET /candidate/interviews/invite/slots — public ─────────
// Returns available slots for the job in the AI invite.
candidatePortalRouter.get(
  "/interviews/invite/slots",
  async (req: any, res: Response) => {
    try {
      const { token } = req.query;
      if (!token) {
        res.status(400).json({ error: "Token is required" });
        return;
      }

      const JWT_SECRET = process.env.JWT_SECRET!;
      const decoded = (require("jsonwebtoken")).verify(token, JWT_SECRET) as any;
      const candidateId = decoded.sub;
      const jobIdOrTitle = decoded.jobId; // This might be jobId or Title depending on how it was signed

      // Find the job ID from the invitation
      const { rows: [inv] } = await db.query(
        `SELECT job_id FROM ai_interview_invitations WHERE candidate_id = $1 AND invite_token = $2`,
        [candidateId, token]
      );

      if (!inv) {
        res.status(404).json({ error: "Invitation not found" });
        return;
      }

      const { rows: slots } = await db.query(
        `SELECT id, slot_date, start_time, end_time, timezone, duration_mins, notes
         FROM interview_slots
         WHERE job_id   = $1
           AND status   = 'available'
           AND slot_date >= CURRENT_DATE
         ORDER BY slot_date, start_time`,
        [inv.job_id]
      );

      res.json(slots);
    } catch (err) {
      logger.error("Get AI interview slots error", err);
      res.status(401).json({ error: "Invalid token" });
    }
  }
);

// ───────── POST /candidate/interviews/invite/book — public ─────────
candidatePortalRouter.post(
  "/interviews/invite/book",
  async (req: any, res: Response) => {
    try {
      const { token, slotId } = req.body;
      if (!token || !slotId) {
        res.status(400).json({ error: "Token and slotId are required" });
        return;
      }

      const JWT_SECRET = process.env.JWT_SECRET!;
      const decoded = (require("jsonwebtoken")).verify(token, JWT_SECRET) as any;
      const candidateId = decoded.sub;

      // Check if slot is still available
      const { rows: [slot] } = await db.query(
        "SELECT status FROM interview_slots WHERE id = $1 FOR UPDATE",
        [slotId]
      );

      if (!slot || slot.status !== "available") {
        res.status(409).json({ error: "Slot no longer available" });
        return;
      }

      // Mark slot as booked and link to invitation
      await db.query(
        `UPDATE interview_slots SET status = 'booked', updated_at = NOW() WHERE id = $1`,
        [slotId]
      );
      
      await db.query(
        `UPDATE ai_interview_invitations 
         SET status = 'scheduled', booked_slot_id = $1, updated_at = NOW() 
         WHERE candidate_id = $2 AND invite_token = $3`,
        [slotId, candidateId, token]
      );

      res.json({ ok: true, message: "Interview scheduled successfully" });
    } catch (err) {
      logger.error("Book AI interview slot error", err);
      res.status(401).json({ error: "Invalid token or operation failed" });
    }
  }
);

candidatePortalRouter.use(authenticateCandidate);

// ───────── GET /candidate/jobs — browse open jobs (candidate-facing) ─────────
candidatePortalRouter.get(
  "/jobs",
  async (_req: AuthRequest, res: Response) => {
    try {
      const { rows } = await db.query(
        `SELECT j.id, j.title, j.department, j.location, j.employment_type,
                j.salary_min, j.salary_max, j.description, j.published_at,
                c.name AS company_name
         FROM jobs j
         LEFT JOIN companies c ON c.id = j.company_id
         WHERE j.status = 'open'
         ORDER BY j.published_at DESC`
      );
      res.json(rows);
    } catch (err) {
      logger.error("Candidate list jobs error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── POST /candidate/apply — apply to a job ─────────
candidatePortalRouter.post(
  "/apply",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      const { jobId, coverLetter } = req.body;

      if (!jobId) {
        res.status(400).json({ error: "jobId is required" });
        return;
      }

      // Verify job exists and is open
      const { rows: jobRows } = await db.query(
        "SELECT id, company_id, status FROM jobs WHERE id = $1",
        [jobId]
      );
      if (jobRows.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      if (jobRows[0].status !== "open") {
        res.status(400).json({ error: "Job is not open for applications" });
        return;
      }

      // Check for duplicate application
      const { rows: existing } = await db.query(
        "SELECT id FROM applications WHERE candidate_id = $1 AND job_id = $2",
        [candidateId, jobId]
      );
      if (existing.length > 0) {
        res.status(409).json({ error: "You have already applied to this job" });
        return;
      }

      // Get candidate's primary resume URL
      const { rows: resumeRows } = await db.query(
        "SELECT file_url FROM candidate_resumes WHERE candidate_id = $1 AND is_primary = true LIMIT 1",
        [candidateId]
      );
      const resumeUrl = resumeRows.length > 0 ? resumeRows[0].file_url : null;

      // Create application
      const { rows } = await db.query(
        `INSERT INTO applications (candidate_id, job_id, status, resume_url, cover_letter, applied_at)
         VALUES ($1, $2, 'applied', $3, $4, NOW())
         RETURNING *`,
        [candidateId, jobId, resumeUrl, coverLetter || null]
      );

      const applicationId = rows[0].id;

      // Place candidate in the Applied pipeline stage for this company
      const { rows: stageRows } = await db.query(
        `SELECT id FROM pipeline_stages
         WHERE (company_id = $1 OR company_id IS NULL) AND name = 'applied'
         ORDER BY company_id NULLS LAST
         LIMIT 1`,
        [jobRows[0].company_id]
      );
      if (stageRows.length > 0) {
        await db.query(
          `INSERT INTO candidate_pipeline (application_id, stage_id, entered_at, updated_at)
           VALUES ($1, $2, NOW(), NOW())
           ON CONFLICT (application_id) DO NOTHING`,
          [applicationId, stageRows[0].id]
        );
      }

      res.status(201).json({
        applicationId,
        jobId,
        status: "applied",
        appliedAt: rows[0].applied_at,
      });
    } catch (err) {
      logger.error("Candidate apply error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidate/applications — my applications ─────────
candidatePortalRouter.get(
  "/applications",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      const { rows } = await db.query(
        `SELECT ap.id, j.title AS job_title, c.name AS company,
                ap.status, ap.applied_at, ps.display AS current_stage
         FROM applications ap
         JOIN jobs j ON j.id = ap.job_id
         LEFT JOIN companies c ON c.id = j.company_id
         LEFT JOIN candidate_pipeline cp ON cp.application_id = ap.id
         LEFT JOIN pipeline_stages ps ON ps.id = cp.stage_id
         WHERE ap.candidate_id = $1
         ORDER BY ap.applied_at DESC`,
        [candidateId]
      );

      res.json(
        rows.map((a: any) => ({
          id: a.id,
          jobTitle: a.job_title,
          company: a.company,
          status: a.status,
          appliedAt: a.applied_at,
          currentStage: a.current_stage || 'Applied',
        }))
      );
    } catch (err) {
      logger.error("List candidate applications error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidate/interviews — my interviews ─────────
candidatePortalRouter.get(
  "/interviews",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      // Match interviews by candidate_id (the FK set at scheduling time).
      // Note: interviews.candidate_email is not always populated, so filtering
      // on it caused scheduled interviews to never appear for the candidate.
      const { rows } = await db.query(
        `SELECT i.id, i.title AS job_title,
                COALESCE(c.name, '') AS company,
                i.scheduled_at, i.status,
                'interview' AS type,
                s.room_id AS session_link
         FROM interviews i
         LEFT JOIN jobs j ON j.id = i.job_id
         LEFT JOIN companies c ON c.id = j.company_id
         LEFT JOIN interview_sessions s ON s.interview_id = i.id
         WHERE i.candidate_id = $1
         ORDER BY i.scheduled_at DESC`,
        [candidateId]
      );

      res.json(
        rows.map((i: any) => ({
          id: i.id,
          jobTitle: i.job_title,
          company: i.company,
          scheduledAt: i.scheduled_at,
          status: i.status,
          type: i.type,
          sessionLink: i.session_link,
        }))
      );
    } catch (err) {
      logger.error("List candidate interviews error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidate/results — my interview results ─────────
candidatePortalRouter.get(
  "/results",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      const { rows: cRows } = await db.query(
        "SELECT email FROM candidates WHERE id = $1",
        [candidateId]
      );
      if (cRows.length === 0) {
        res.json([]);
        return;
      }

      const { rows } = await db.query(
        `SELECT DISTINCT ON (i.id)
                i.id, i.title AS job_title, comp.name AS company,
                i.scheduled_at AS interview_date,
                CASE
                  WHEN i.status = 'completed' THEN 'passed'
                  WHEN i.status = 'cancelled' THEN 'failed'
                  ELSE 'pending'
                END AS outcome,
                COALESCE(avs.avg_technical, f.technical_score) AS score,
                COALESCE(avs.report->>'recommendation', f.recommendation) AS feedback
         FROM interviews i
         LEFT JOIN jobs j ON j.id = i.job_id
         LEFT JOIN companies comp ON comp.id = j.company_id
         LEFT JOIN ai_voice_sessions avs ON avs.interview_id = i.id
         LEFT JOIN interview_feedback f ON f.interview_id = i.id
         WHERE i.candidate_email = $1
           AND i.status IN ('completed', 'cancelled')
         ORDER BY i.id, i.scheduled_at DESC`,
        [cRows[0].email]
      );

      res.json(
        rows.map((r: any) => ({
          id: r.id,
          jobTitle: r.job_title,
          company: r.company,
          interviewDate: r.interview_date,
          outcome: r.outcome,
          score: r.score,
          feedback: r.feedback,
        }))
      );
    } catch (err) {
      logger.error("List candidate results error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── GET /candidate/profile — full candidate profile (self-service) ─────────
candidatePortalRouter.get(
  "/profile",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      const { rows } = await db.query(
        `SELECT id, email, phone, first_name, last_name, resume_url, status,
                headline, summary, location, linkedin_url, created_at
         FROM candidates WHERE id = $1`,
        [candidateId]
      );

      if (rows.length === 0) {
        res.status(404).json({ error: "Candidate not found" });
        return;
      }

      const candidate = rows[0];

      const [skillsRes, expRes, eduRes, resumesRes, certsRes, profileRes] = await Promise.all([
        db.query(
          `SELECT s.id, s.name, cs.years, cs.source
           FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
           WHERE cs.candidate_id = $1`,
          [candidateId]
        ),
        db.query(
          `SELECT * FROM candidate_experience WHERE candidate_id = $1 ORDER BY start_date DESC`,
          [candidateId]
        ),
        db.query(
          `SELECT * FROM candidate_education WHERE candidate_id = $1 ORDER BY start_date DESC`,
          [candidateId]
        ),
        db.query(
          `SELECT id, file_name, file_url, mime_type, file_size, is_primary, uploaded_at
           FROM candidate_resumes WHERE candidate_id = $1 ORDER BY uploaded_at DESC`,
          [candidateId]
        ),
        db.query(
          `SELECT id, name, issuer, issued_date, expiry_date, credential_url
           FROM candidate_certifications WHERE candidate_id = $1 ORDER BY issued_date DESC NULLS LAST`,
          [candidateId]
        ),
        db.query(
          `SELECT summary, years_experience, current_company, "current_role"
           FROM candidate_profiles WHERE candidate_id = $1`,
          [candidateId]
        ),
      ]);

      res.json({
        ...candidate,
        skills: skillsRes.rows,
        experience: expRes.rows,
        education: eduRes.rows,
        resumes: resumesRes.rows,
        certifications: certsRes.rows,
        parsedProfile: profileRes.rows[0] || null,
      });
    } catch (err) {
      logger.error("Get candidate profile error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ───────── PATCH /candidate/profile — update own profile ─────────
candidatePortalRouter.patch(
  "/profile",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      const { firstName, lastName, phone, headline, summary, location, linkedinUrl } = req.body;

      const setClauses: string[] = ["updated_at = NOW()"];
      const params: any[] = [];
      let idx = 1;

      if (firstName !== undefined) { setClauses.push(`first_name = $${idx++}`); params.push(firstName); }
      if (lastName !== undefined) { setClauses.push(`last_name = $${idx++}`); params.push(lastName); }
      if (phone !== undefined) { setClauses.push(`phone = $${idx++}`); params.push(phone); }
      if (headline !== undefined) { setClauses.push(`headline = $${idx++}`); params.push(headline); }
      if (summary !== undefined) { setClauses.push(`summary = $${idx++}`); params.push(summary); }
      if (location !== undefined) { setClauses.push(`location = $${idx++}`); params.push(location); }
      if (linkedinUrl !== undefined) { setClauses.push(`linkedin_url = $${idx++}`); params.push(linkedinUrl); }

      params.push(candidateId);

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
      logger.error("Update candidate profile error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Candidate Scheduling Endpoints (Phase 4)
// ─────────────────────────────────────────────────────────────────────────────

// GET /candidate/schedule/invitations — list my scheduling invitations
candidatePortalRouter.get(
  "/schedule/invitations",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      const { rows } = await db.query(
        `SELECT si.id, si.job_id, si.application_id, si.status,
                si.invite_token, si.expires_at, si.email_sent_at,
                si.responded_at, si.booked_slot_id, si.reject_reason,
                j.title AS job_title,
                c.name  AS company_name
         FROM scheduling_invitations si
         JOIN jobs      j ON j.id = si.job_id
         JOIN companies c ON c.id = si.company_id
         WHERE si.candidate_id = $1
         ORDER BY si.created_at DESC`,
        [candidateId]
      );

      res.json(rows.map((r: any) => ({
        id: r.id,
        jobTitle: r.job_title,
        companyName: r.company_name,
        status: r.status,
        inviteToken: r.invite_token,
        expiresAt: r.expires_at,
      })));
    } catch (err) {
      logger.error("List scheduling invitations error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// GET /candidate/schedule/slots/:token — view available slots for an invite token
// The token encodes candidateId + jobId; we surface available slots for that job.
candidatePortalRouter.get(
  "/schedule/slots/:token",
  async (req: AuthRequest, res: Response) => {
    try {
      const { token } = req.params;

      // Resolve the invitation to get job / company
      const { rows: [inv] } = await db.query(
        `SELECT candidate_id, job_id, company_id, status, expires_at
         FROM scheduling_invitations
         WHERE invite_token = $1`,
        [token]
      );

      if (!inv) {
        res.status(404).json({ error: "Invitation not found" });
        return;
      }

      // Ensure token belongs to this authenticated candidate
      if (inv.candidate_id !== req.candidate!.candidateId) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }

      if (new Date(inv.expires_at) < new Date()) {
        res.status(410).json({ error: "Invitation has expired" });
        return;
      }

      if (inv.status === "booked") {
        res.status(409).json({ error: "You have already booked a slot for this job" });
        return;
      }

      const { rows: slots } = await db.query(
        `SELECT id, slot_date, start_time, end_time, timezone, duration_mins, notes
         FROM interview_slots
         WHERE job_id   = $1
           AND company_id = $2
           AND status   = 'available'
           AND slot_date >= CURRENT_DATE
         ORDER BY slot_date, start_time`,
        [inv.job_id, inv.company_id]
      );

      res.json({ invitation: inv, slots });
    } catch (err) {
      logger.error("List available slots error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// POST /candidate/schedule/book — book a slot (proxied to interview-service for SELECT FOR UPDATE)
candidatePortalRouter.post(
  "/schedule/book",
  async (req: AuthRequest, res: Response) => {
    try {
      const { slotId, inviteToken } = req.body;

      if (!slotId || !inviteToken) {
        res.status(400).json({ error: "slotId and inviteToken are required" });
        return;
      }

      // Forward to interview-service — it owns the SELECT FOR UPDATE locking logic
      const interviewServiceUrl =
        process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000";

      const upstream = await fetch(`${interviewServiceUrl}/slots/book`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Pass the scheduling invite token; interview-service uses candidateFromToken middleware
          Authorization: `Bearer ${inviteToken}`,
        },
        body: JSON.stringify({ slotId, inviteToken }),
      });

      const body = await upstream.json();
      res.status(upstream.status).json(body);
    } catch (err) {
      logger.error("Proxy slot booking error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// POST /candidate/schedule/respond — accept or reject a scheduling invitation
candidatePortalRouter.post(
  "/schedule/respond",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      const { inviteToken, action, rejectReason } = req.body as {
        inviteToken: string;
        action: "accept" | "reject";
        rejectReason?: string;
      };

      if (!inviteToken || !action) {
        res.status(400).json({ error: "inviteToken and action are required" });
        return;
      }
      if (!["accept", "reject"].includes(action)) {
        res.status(400).json({ error: "action must be 'accept' or 'reject'" });
        return;
      }

      const { rows: [inv] } = await db.query(
        `SELECT id, candidate_id, status FROM scheduling_invitations WHERE invite_token = $1`,
        [inviteToken]
      );

      if (!inv) {
        res.status(404).json({ error: "Invitation not found" });
        return;
      }
      if (inv.candidate_id !== candidateId) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      if (!["pending", "slots_offered"].includes(inv.status)) {
        res.status(409).json({ error: `Invitation is already ${inv.status}` });
        return;
      }

      if (action === "reject") {
        await db.query(
          `UPDATE scheduling_invitations
           SET status = 'rejected', reject_reason = $1, responded_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [rejectReason || null, inv.id]
        );
        res.json({ status: "rejected" });
        return;
      }

      // action === "accept" — surface available slots so candidate can pick one next
      await db.query(
        `UPDATE scheduling_invitations
         SET status = 'slots_offered', responded_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status = 'pending'`,
        [inv.id]
      );
      res.json({ status: "slots_offered", message: "Choose a slot to complete booking" });
    } catch (err) {
      logger.error("Scheduling invitation respond error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────

// ───────── POST /candidate/resumes — upload resume (self-service) ─────────
candidatePortalRouter.post(
  "/resumes",
  upload.single("resume"),
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;

      if (!req.file) {
        res.status(400).json({ error: "No file uploaded or invalid file type (pdf/doc/docx)" });
        return;
      }

      const fileUrl = `/uploads/resumes/${req.file.filename}`;

      const { rows: existingResumes } = await db.query(
        "SELECT id FROM candidate_resumes WHERE candidate_id = $1",
        [candidateId]
      );
      const isPrimary = existingResumes.length === 0;

      const { rows } = await db.query(
        `INSERT INTO candidate_resumes (candidate_id, file_url, file_name, file_size, mime_type, is_primary)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [candidateId, fileUrl, req.file.originalname, req.file.size, req.file.mimetype, isPrimary]
      );

      if (isPrimary) {
        await db.query("UPDATE candidates SET resume_url = $1 WHERE id = $2", [fileUrl, candidateId]);
      }

      // Trigger AI parsing via queue
      const { jobId } = req.body;
      await resumeParseQueue.add("parse", {
        resumeId: rows[0].id,
        candidateId,
        fileUrl,
        jobId,
      });

      res.status(201).json(rows[0]);
    } catch (err) {
      logger.error("Upload candidate resume error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─── Notifications ──────────────────────────────────────────────────────────

// GET /candidate/notifications — paginated notifications for this candidate
candidatePortalRouter.get(
  "/notifications",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      const limit = Math.min(parseInt(req.query.limit as string || "50"), 100);
      const unreadOnly = req.query.unread === "true";

      const { rows } = await db.query(
        `SELECT id, type, title, message, link, read_status AS is_read, created_at
         FROM notifications
         WHERE candidate_id = $1
           ${unreadOnly ? "AND read_status = false" : ""}
         ORDER BY created_at DESC
         LIMIT $2`,
        [candidateId, limit]
      );

      const unreadCount = unreadOnly
        ? rows.length
        : rows.filter((n: any) => !n.is_read).length;

      res.json({ notifications: rows, unreadCount });
    } catch (err) {
      logger.error("List candidate notifications error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PATCH /candidate/notifications/read-all — mark all as read
candidatePortalRouter.patch(
  "/notifications/read-all",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      await db.query(
        `UPDATE notifications SET read_status = true WHERE candidate_id = $1 AND read_status = false`,
        [candidateId]
      );
      res.json({ ok: true });
    } catch (err) {
      logger.error("Mark all notifications read error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PATCH /candidate/notifications/:id/read — mark one notification as read
candidatePortalRouter.patch(
  "/notifications/:notifId/read",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
      const { notifId } = req.params;
      await db.query(
        `UPDATE notifications SET read_status = true WHERE id = $1 AND candidate_id = $2`,
        [notifId, candidateId]
      );
      res.json({ ok: true });
    } catch (err) {
      logger.error("Mark notification read error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
 
// ───────── GET /candidate/assessments — list coding assessment invitations ─────────
candidatePortalRouter.get(
  "/assessments",
  async (req: AuthRequest, res: Response) => {
    try {
      const candidateId = req.candidate!.candidateId;
 
      const { rows } = await db.query(
        `SELECT cts.id, cts.status, cts.invite_token, cts.expires_at,
                ct.title AS test_title, j.title AS job_title, comp.name AS company_name
         FROM coding_test_sessions cts
         JOIN coding_tests ct ON ct.id = cts.test_id
         JOIN jobs j ON j.id = cts.job_id
         JOIN companies comp ON comp.id = j.company_id
         WHERE cts.candidate_id = $1
         ORDER BY cts.created_at DESC`,
        [candidateId]
      );
 
      res.json(rows);
    } catch (err) {
      logger.error("List candidate assessments error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
