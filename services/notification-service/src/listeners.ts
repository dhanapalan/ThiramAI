import { redisSub } from "./index";
import { db } from "./index";
import { logger } from "./logger";
import { emailQueue } from "./queues/email.queue";
import { handleCandidateScored, handleCandidateApproved } from "./workflow";

interface InterviewScheduledEvent {
  interviewId: string;
  jobId: string;
  candidateId: string;
  scheduledAt: string;
  panelMembers: Array<{ userId: string }>;
  roomId: string;
  createdBy: string;
}

interface InterviewRescheduledEvent {
  interviewId: string;
  oldScheduledAt: string;
  newScheduledAt: string;
  reason?: string;
  rescheduledBy: string;
}

interface InterviewCancelledEvent {
  interviewId: string;
  reason?: string;
  cancelledBy: string;
}

export function listenForEvents() {
  redisSub.subscribe(
    "interview:scheduled",
    "interview:rescheduled",
    "interview:cancelled",
    "session:started",
    "session:ended",
    // Phase 3 — workflow automation
    "evaluation.complete",
    "candidate.manual_invite",
    "candidate.approved"
  );

  redisSub.on("message", async (channel: string, message: string) => {
    try {
      const data = JSON.parse(message);
      switch (channel) {
        case "interview:scheduled":
          await handleInterviewScheduled(data);
          break;
        case "interview:rescheduled":
          await handleInterviewRescheduled(data);
          break;
        case "interview:cancelled":
          await handleInterviewCancelled(data);
          break;
        case "session:started":
          await handleSessionStarted(data);
          break;
        case "session:ended":
          await handleSessionEnded(data);
          break;
        case "evaluation.complete":
          await handleEvaluationComplete(data);
          break;
        case "candidate.manual_invite":
          await handleCandidateScored(data, db);
          break;
        case "candidate.approved":
          await handleCandidateApproved(data, db);
          break;
      }
    } catch (err) {
      logger.error(`Error handling event on ${channel}`, err);
    }
  });

  logger.info("Notification event listeners registered");
}

async function handleInterviewScheduled(event: InterviewScheduledEvent) {
  logger.info(`Interview scheduled: ${event.interviewId}`);

  // Get interview details
  const { rows: [interview] } = await db.query(`
    SELECT i.title, i.scheduled_at, i.duration, i.interview_type,
      c.first_name || ' ' || c.last_name AS candidate_name, c.email AS candidate_email,
      j.title AS job_title
    FROM interviews i
    LEFT JOIN candidates c ON c.id = i.candidate_id
    LEFT JOIN jobs j ON j.id = i.job_id
    WHERE i.id = $1
  `, [event.interviewId]);

  if (!interview) return;

  const scheduledTime = new Date(event.scheduledAt).toLocaleString();

  // Notify each panel member
  for (const member of event.panelMembers) {
    const { rows: [user] } = await db.query(
      `SELECT email, first_name FROM users WHERE id = $1`, [member.userId]
    );
    if (!user) continue;

    // Save in-app notification
    await db.query(`
      INSERT INTO notifications (user_id, type, title, message, link)
      VALUES ($1, 'action_required', $2, $3, $4)
    `, [
      member.userId,
      "Interview Scheduled",
      `You have been assigned as an interviewer for ${interview.candidate_name} - ${interview.job_title} on ${scheduledTime}`,
      `/recruiter/interviews/${event.interviewId}`,
    ]);

    // Send email
    await emailQueue.add("send", {
      to: user.email,
      subject: `Interview Scheduled: ${interview.candidate_name} - ${interview.job_title}`,
      html: `
        <h2>Interview Scheduled</h2>
        <p>Hi ${user.first_name},</p>
        <p>You have been assigned as an interviewer for the following interview:</p>
        <ul>
          <li><strong>Candidate:</strong> ${interview.candidate_name}</li>
          <li><strong>Position:</strong> ${interview.job_title}</li>
          <li><strong>Date/Time:</strong> ${scheduledTime}</li>
          <li><strong>Duration:</strong> ${interview.duration} minutes</li>
          <li><strong>Type:</strong> ${interview.interview_type}</li>
        </ul>
        <p>Room ID: ${event.roomId}</p>
      `,
    });
  }

  // Notify candidate
  if (interview.candidate_email) {
    const { rows: [cand] } = await db.query(
      `SELECT id FROM candidates WHERE email = $1`, [interview.candidate_email]
    );
    if (cand) {
      await db.query(`
        INSERT INTO notifications (candidate_id, type, title, message)
        VALUES ($1, 'info', $2, $3)
      `, [
        cand.id,
        "Interview Scheduled",
        `Your interview for ${interview.job_title} is scheduled on ${scheduledTime}`,
      ]);
    }

    await emailQueue.add("send", {
      to: interview.candidate_email,
      subject: `Interview Invitation: ${interview.job_title}`,
      html: `
        <h2>Interview Invitation</h2>
        <p>Dear ${interview.candidate_name},</p>
        <p>Your interview has been scheduled:</p>
        <ul>
          <li><strong>Position:</strong> ${interview.job_title}</li>
          <li><strong>Date/Time:</strong> ${scheduledTime}</li>
          <li><strong>Duration:</strong> ${interview.duration} minutes</li>
          <li><strong>Type:</strong> ${interview.interview_type}</li>
        </ul>
        <p>You will receive a link to join the session before the scheduled time.</p>
      `,
    });
  }
}

async function handleInterviewRescheduled(event: InterviewRescheduledEvent) {
  logger.info(`Interview rescheduled: ${event.interviewId}`);

  const { rows: invitations } = await db.query(`
    SELECT ii.invitee_email, ii.invitee_role, u.first_name
    FROM interview_invitations ii
    LEFT JOIN users u ON u.id = ii.invitee_user_id
    WHERE ii.interview_id = $1
  `, [event.interviewId]);

  const { rows: [interview] } = await db.query(`
    SELECT i.title, j.title AS job_title,
      c.first_name || ' ' || c.last_name AS candidate_name
    FROM interviews i
    LEFT JOIN jobs j ON j.id = i.job_id
    LEFT JOIN candidates c ON c.id = i.candidate_id
    WHERE i.id = $1
  `, [event.interviewId]);

  const oldTime = new Date(event.oldScheduledAt).toLocaleString();
  const newTime = new Date(event.newScheduledAt).toLocaleString();

  for (const inv of invitations) {
    await emailQueue.add("send", {
      to: inv.invitee_email,
      subject: `Interview Rescheduled: ${interview?.job_title || "Interview"}`,
      html: `
        <h2>Interview Rescheduled</h2>
        <p>Hi ${inv.first_name || "there"},</p>
        <p>The interview for ${interview?.candidate_name || "a candidate"} has been rescheduled:</p>
        <ul>
          <li><strong>Previous Time:</strong> ${oldTime}</li>
          <li><strong>New Time:</strong> ${newTime}</li>
          ${event.reason ? `<li><strong>Reason:</strong> ${event.reason}</li>` : ""}
        </ul>
      `,
    });
  }
}

async function handleInterviewCancelled(event: InterviewCancelledEvent) {
  logger.info(`Interview cancelled: ${event.interviewId}`);

  const { rows: invitations } = await db.query(`
    SELECT ii.invitee_email, ii.invitee_role, u.first_name
    FROM interview_invitations ii
    LEFT JOIN users u ON u.id = ii.invitee_user_id
    WHERE ii.interview_id = $1
  `, [event.interviewId]);

  const { rows: [interview] } = await db.query(`
    SELECT j.title AS job_title, c.first_name || ' ' || c.last_name AS candidate_name
    FROM interviews i
    LEFT JOIN jobs j ON j.id = i.job_id
    LEFT JOIN candidates c ON c.id = i.candidate_id
    WHERE i.id = $1
  `, [event.interviewId]);

  for (const inv of invitations) {
    await emailQueue.add("send", {
      to: inv.invitee_email,
      subject: `Interview Cancelled: ${interview?.job_title || "Interview"}`,
      html: `
        <h2>Interview Cancelled</h2>
        <p>Hi ${inv.first_name || "there"},</p>
        <p>The interview for ${interview?.candidate_name || "a candidate"} - ${interview?.job_title || ""} has been cancelled.</p>
        ${event.reason ? `<p><strong>Reason:</strong> ${event.reason}</p>` : ""}
      `,
    });
  }
}

async function handleSessionStarted(data: { sessionId: string; interviewId: string; roomId: string }) {
  logger.info(`Session started: ${data.sessionId}`);

  const { rows: panels } = await db.query(`
    SELECT ip.interviewer_id, u.first_name, u.email
    FROM interview_panels ip JOIN users u ON u.id = ip.interviewer_id
    WHERE ip.interview_id = $1
  `, [data.interviewId]);

  for (const p of panels) {
    await db.query(`
      INSERT INTO notifications (user_id, type, title, message, link)
      VALUES ($1, 'info', 'Interview Session Started', $2, $3)
    `, [p.interviewer_id, `The interview session has started. Room: ${data.roomId}`, `/interview/room/${data.roomId}`]);
  }
}

async function handleSessionEnded(data: { sessionId: string; interviewId: string }) {
  logger.info(`Session ended: ${data.sessionId}`);

  const { rows: panels } = await db.query(`
    SELECT ip.interviewer_id FROM interview_panels ip WHERE ip.interview_id = $1
  `, [data.interviewId]);

  for (const p of panels) {
    await db.query(`
      INSERT INTO notifications (user_id, type, title, message, link)
      VALUES ($1, 'action_required', 'Submit Interview Feedback', $2, $3)
    `, [p.interviewer_id, "The interview session has ended. Please submit your feedback.", `/interview/${data.interviewId}/feedback`]);
  }
}

// ── Phase 6: evaluation.complete ─────────────────────────────────────────────

interface EvaluationCompleteEvent {
  candidateId: string;
  jobId: string;
  applicationId?: string;
  finalEvalId: string;
  recommendation: string;
  recommendationLabel: string;
  finalScore: number;
  suggestedNextStep: string;
}

async function handleEvaluationComplete(event: EvaluationCompleteEvent) {
  logger.info(`Evaluation complete for candidate ${event.candidateId} — ${event.recommendationLabel}`);

  // Get candidate info
  const { rows: [candidate] } = await db.query(
    `SELECT first_name, last_name, email FROM candidates WHERE id = $1`,
    [event.candidateId]
  );
  if (!candidate) return;

  const { rows: [job] } = await db.query(
    `SELECT title, company_id FROM jobs WHERE id = $1`,
    [event.jobId]
  );
  if (!job) return;

  // Notify all recruiters / hiring managers / admins for this company
  const { rows: recruiters } = await db.query(
    `SELECT u.id, u.email, u.first_name
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE u.company_id = $1 AND r.name IN ('admin','recruiter','hiring_manager')`,
    [job.company_id]
  );

  const badgeColor: Record<string, string> = {
    hire: "🟢", hold: "🟡", reject: "🔴",
  };
  const badge = badgeColor[event.recommendation] ?? "⚪";
  const candidateName = `${candidate.first_name} ${candidate.last_name}`;

  for (const recruiter of recruiters) {
    // In-app notification
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message, link)
       VALUES ($1, 'action_required', $2, $3, $4)`,
      [
        recruiter.id,
        `${badge} Evaluation: ${candidateName} — ${event.recommendationLabel}`,
        `Final score: ${event.finalScore?.toFixed(0)}/100. Suggested: ${event.suggestedNextStep}`,
        `/recruiter/candidates/${event.candidateId}/${event.jobId}/evaluation`,
      ]
    );

    // Email
    await emailQueue.add("send", {
      to: recruiter.email,
      subject: `${badge} Interview Evaluation: ${candidateName} — ${event.recommendationLabel}`,
      html: `
        <h2>AI Interview Evaluation Complete</h2>
        <p>Hi ${recruiter.first_name},</p>
        <p>The AI interview evaluation for <strong>${candidateName}</strong> applying for <strong>${job.title}</strong> is ready.</p>
        <table style="border-collapse:collapse;width:100%;max-width:400px">
          <tr><td style="padding:6px;border:1px solid #e5e7eb"><strong>Final Score</strong></td>
              <td style="padding:6px;border:1px solid #e5e7eb">${event.finalScore?.toFixed(1)}/100</td></tr>
          <tr><td style="padding:6px;border:1px solid #e5e7eb"><strong>Recommendation</strong></td>
              <td style="padding:6px;border:1px solid #e5e7eb">${badge} ${event.recommendationLabel}</td></tr>
          <tr><td style="padding:6px;border:1px solid #e5e7eb"><strong>Suggested Action</strong></td>
              <td style="padding:6px;border:1px solid #e5e7eb">${event.suggestedNextStep}</td></tr>
        </table>
        <p style="margin-top:16px">
          <a href="/recruiter/candidates/${event.candidateId}/${event.jobId}/evaluation"
             style="background:#4f46e5;color:white;padding:10px 20px;border-radius:6px;text-decoration:none">
            View Full Evaluation
          </a>
        </p>
      `,
    });
  }
}
