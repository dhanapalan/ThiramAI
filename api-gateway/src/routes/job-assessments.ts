import { Router, Response } from "express";
import { db } from "../db";
import { logger } from "../logger";
import { sendAssessmentInviteEmail } from "../mailer";
import { authenticate, AuthRequest, requireAnyPermission } from "../middleware/auth";

export const jobAssessmentsRouter = Router();

jobAssessmentsRouter.use(authenticate, requireAnyPermission("manage_assessments", "view_assessments", "view_candidates"));

// POST /jobs/:jobId/assessments/:testId/invite
// Body: { candidates: [{ email: string; firstName?: string; lastName?: string }] }
jobAssessmentsRouter.post(
  "/:jobId/assessments/:testId/invite",
  async (req: AuthRequest, res: Response) => {
    try {
      const { jobId, testId } = req.params;
      const { candidates } = req.body as {
        candidates?: { email: string; firstName?: string; lastName?: string }[];
      };

      if (!Array.isArray(candidates) || candidates.length === 0) {
        res.status(400).json({ error: "candidates array is required" });
        return;
      }

      // Verify job belongs to this company (or admin)
      const { rows: jobRows } = await db.query(
        `SELECT j.id, j.company_id, j.title AS job_title, c.name AS company_name,
                COALESCE(t.title, $2) AS assessment_title
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         LEFT JOIN coding_tests t ON t.id = $2
         WHERE j.id = $1`,
        [jobId, testId]
      );
      if (jobRows.length === 0) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      const jobCompanyId = jobRows[0].company_id as string;
      if (
        !req.user!.roles.includes("admin") &&
        req.user!.companyId &&
        jobCompanyId !== req.user!.companyId
      ) {
        res.status(403).json({ error: "Cross-tenant access denied" });
        return;
      }

      const results: {
        email: string;
        status: "invited" | "skipped" | "error";
        message?: string;
      }[] = [];

      for (const raw of candidates) {
        const email = (raw.email || "").toLowerCase().trim();
        if (!email) {
          results.push({ email: raw.email, status: "skipped", message: "Missing email" });
          continue;
        }

        try {
          // Find or create candidate
          const { rows: existingCandidate } = await db.query(
            "SELECT id FROM candidates WHERE email = $1",
            [email]
          );

          let candidateId: string;
          if (existingCandidate.length > 0) {
            candidateId = existingCandidate[0].id;
          } else {
            const { rows: inserted } = await db.query(
              `INSERT INTO candidates (id, email, first_name, last_name, status)
               VALUES (gen_random_uuid(), $1, $2, $3, 'new')
               RETURNING id`,
              [email, raw.firstName || "", raw.lastName || ""]
            );
            candidateId = inserted[0].id;
          }

          // Ensure application exists
          const { rows: existingApp } = await db.query(
            "SELECT id FROM applications WHERE candidate_id = $1 AND job_id = $2",
            [candidateId, jobId]
          );

          let applicationId: string;
          if (existingApp.length > 0) {
            applicationId = existingApp[0].id;
          } else {
            const { rows: appInsert } = await db.query(
              `INSERT INTO applications (id, candidate_id, job_id, status)
               VALUES (gen_random_uuid(), $1, $2, 'applied')
               RETURNING id`,
              [candidateId, jobId]
            );
            applicationId = appInsert[0].id;
          }

          // Call coding assessment service to create/update invite
          const codingBase =
            process.env.CODING_SERVICE_URL || "http://coding-assessment-service:4008";
          const inviteRes = await fetch(
            `${codingBase}/tests/${encodeURIComponent(testId)}/invite`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                // Forward user JWT so coding service can apply RBAC / company scoping
                Authorization: req.headers.authorization || "",
              },
              body: JSON.stringify({ candidate_id: candidateId }),
            }
          );

          if (!inviteRes.ok) {
            const text = await inviteRes.text();
            logger.warn("Coding invite failed", {
              status: inviteRes.status,
              body: text,
            });
            results.push({
              email,
              status: "error",
              message: "Failed to create assessment invite",
            });
            continue;
          }

          const invitePayload = await inviteRes.json().catch(() => ({})) as Record<string, unknown>;
          const inviteToken =
            (invitePayload && (invitePayload.inviteToken as string)) || null;

          if (inviteToken) {
            await sendAssessmentInviteEmail({
              to: email,
              candidateName: raw.firstName || undefined,
              jobTitle: jobRows[0].job_title,
              companyName: jobRows[0].company_name,
              assessmentTitle: jobRows[0].assessment_title,
              inviteToken,
              companyId: jobCompanyId,
            });
          }

          // Optionally: write audit_log
          await db
            .query(
              `INSERT INTO audit_log (user_id, action, resource, resource_id, ip_address, metadata)
               VALUES ($1, 'invite_candidate_assessment', 'applications', $2, $3, $4)`,
              [
                req.user!.userId,
                applicationId,
                req.ip,
                JSON.stringify({ candidateId, jobId, testId, inviteToken }),
              ]
            )
            .catch(() => {});

          results.push({ email, status: "invited" });
        } catch (err) {
          logger.error("Job assessment invite error", err);
          results.push({
            email,
            status: "error",
            message: "Unexpected error while inviting candidate",
          });
        }
      }

      res.status(207).json({ results });
    } catch (err) {
      logger.error("Job assessments bulk invite error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

