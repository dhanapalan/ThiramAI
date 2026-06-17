import nodemailer from "nodemailer";
import { db } from "./db";
import { logger } from "./logger";
import crypto from "crypto";

// ─── Load SMTP config: DB first, env-var fallback ──────────────────────────
interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  recruiterAppUrl: string;
  candidateAppUrl: string;
}

async function loadSmtpConfig(companyId?: string): Promise<SmtpConfig | null> {
  try {
    // 1. Try Company specific settings first
    if (companyId) {
      const { rows: companyRows } = await db.query(
        `SELECT smtp_settings FROM company_settings WHERE company_id = $1`,
        [companyId]
      );
      if (companyRows.length > 0 && companyRows[0].smtp_settings) {
        const s = companyRows[0].smtp_settings;
        if (s.host && s.user && s.pass) {
          return {
            host: s.host,
            port: s.port || 587,
            user: s.user,
            pass: s.pass,
            from: s.from || process.env.EMAIL_FROM || "noreply@thiram.ai",
            recruiterAppUrl: process.env.RECRUITER_APP_URL || "http://localhost:3001",
            candidateAppUrl: process.env.CANDIDATE_APP_URL || "http://localhost:3000"
          };
        }
      }
    }

    // 2. Fallback to platform settings
    const { rows } = await db.query(
      `SELECT key, value FROM platform_settings
       WHERE category = 'email'`
    );
    const s: Record<string, string> = {};
    for (const r of rows) s[r.key] = r.value ?? "";

    const host = s["smtp_host"] || process.env.SMTP_HOST || "";
    const user = s["smtp_user"] || process.env.SMTP_USER || "";
    const pass = s["smtp_pass"] || process.env.SMTP_PASS || "";
    const port = parseInt(s["smtp_port"] || process.env.SMTP_PORT || "587", 10);
    const from = s["email_from"] || process.env.EMAIL_FROM || "noreply@thiram.ai";
    const recruiterAppUrl =
      s["recruiter_app_url"] || process.env.RECRUITER_APP_URL || "http://localhost:3001";
    const candidateAppUrl =
      s["candidate_app_url"] || process.env.CANDIDATE_APP_URL || "http://localhost:3000";

    if (!host || !user || !pass) return null;
    return { host, port, user, pass, from, recruiterAppUrl, candidateAppUrl };
  } catch (err) {
    logger.error("Load SMTP config error", err);
    // DB may not have the table yet during startup — fall back to env
    const host = process.env.SMTP_HOST || "";
    const user = process.env.SMTP_USER || "";
    const pass = process.env.SMTP_PASS || "";
    const port = parseInt(process.env.SMTP_PORT || "587", 10);
    const from = process.env.EMAIL_FROM || "noreply@thiram.ai";
    const recruiterAppUrl = process.env.RECRUITER_APP_URL || "http://localhost:3001";
    const candidateAppUrl = process.env.CANDIDATE_APP_URL || "http://localhost:3000";
    if (!host || !user || !pass) return null;
    return { host, port, user, pass, from, recruiterAppUrl, candidateAppUrl };
  }
}

// ─── Core send (reads config fresh each call — lightweight, no stale cache) ──
async function send(
  options: {
    to: string;
    subject: string;
    html: string;
    text?: string;
  },
  companyId?: string
): Promise<void> {
  const cfg = await loadSmtpConfig(companyId);

  if (!cfg) {
    // Dev fallback — print to console so OTP / links are visible in docker logs
    logger.warn("SMTP not configured — emails will be logged to console only");
    logger.info(`[EMAIL → ${options.to}] ${options.subject}\n${options.text ?? options.html}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465 || (cfg as any).secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });

  try {
    await transporter.sendMail({ from: cfg.from, ...options });
    logger.info(`Email sent to ${options.to}: ${options.subject}`);
  } catch (err) {
    logger.error(`Failed to send email to ${options.to}`, err);
    // Don't throw — email failure must not break the API response
  }
}

// ─── OTP email ──────────────────────────────────────────────────────────────
export async function sendOtpEmail(to: string, otp: string, expiryMinutes: number): Promise<void> {
  await send({
    to,
    subject: "Your login verification code",
    text: `Your verification code is: ${otp}\n\nThis code expires in ${expiryMinutes} minutes.\n\nIf you did not request this, ignore this email.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
        <h2 style="color:#4f46e5">Verify your identity</h2>
        <p>Use the code below to sign in. It expires in <strong>${expiryMinutes} minutes</strong>.</p>
        <div style="font-size:40px;font-weight:bold;letter-spacing:12px;text-align:center;
                    background:#f5f3ff;border-radius:8px;padding:24px;margin:24px 0;color:#4f46e5">
          ${otp}
        </div>
        <p style="color:#6b7280;font-size:13px">If you did not request this code, you can safely ignore this email.</p>
      </div>`,
  });
}

// ─── Staff invitation email ──────────────────────────────────────────────────
export async function sendUserInvitationEmail(options: {
  to: string;
  companyName: string;
  roleName: string;
  token: string;
  companyId?: string;
  inviterName?: string;
}): Promise<void> {
  const cfg = await loadSmtpConfig(options.companyId);
  const recruiterAppUrl = cfg?.recruiterAppUrl ?? process.env.RECRUITER_APP_URL ?? "http://localhost:3001";
  const acceptUrl = `${recruiterAppUrl}/auth/accept-invite?token=${options.token}`;
  const inviterLabel = options.inviterName ? `<strong>${options.inviterName}</strong>` : "Someone";

  await send({
    to: options.to,
    subject: `You've been invited to join ${options.companyName} on ThiramAI`,
    text: `You have been invited to join ${options.companyName} as ${options.roleName}.\n\nAccept your invitation: ${acceptUrl}\n\nThis link expires in 7 days.`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
        <h2 style="color:#4f46e5">You're invited!</h2>
        <p>${inviterLabel} has invited you to join <strong>${options.companyName}</strong> as <strong>${options.roleName}</strong> on ThiramAI.</p>
        <div style="text-align:center;margin:32px 0">
          <a href="${acceptUrl}"
             style="background:#4f46e5;color:#fff;padding:12px 28px;border-radius:6px;
                    text-decoration:none;font-weight:bold;display:inline-block">
            Accept Invitation
          </a>
        </div>
        <p style="color:#6b7280;font-size:13px">This invitation link expires in 7 days. If you did not expect this, you can ignore this email.</p>
        <p style="color:#6b7280;font-size:13px">Or copy this link: ${acceptUrl}</p>
      </div>`,
  }, options.companyId);
}

// ─── Assessment invitation email ─────────────────────────────────────────────
export async function sendAssessmentInviteEmail(options: {
  to: string;
  candidateName?: string;
  jobTitle: string;
  companyName: string;
  assessmentTitle: string;
  inviteToken: string;
  companyId?: string;
}): Promise<void> {
  const cfg = await loadSmtpConfig(options.companyId);
  const candidateAppUrl = cfg?.candidateAppUrl ?? process.env.CANDIDATE_APP_URL ?? "http://localhost:3000";
  const assessUrl = `${candidateAppUrl}/assessments?token=${options.inviteToken}`;
  const greeting = options.candidateName ? `Hi ${options.candidateName},` : "Hello,";

  await send({
    to: options.to,
    subject: `Assessment invitation: ${options.assessmentTitle} — ${options.companyName}`,
    text: `${greeting}\n\nYou have been invited to complete an assessment for the ${options.jobTitle} position at ${options.companyName}.\n\nAssessment: ${options.assessmentTitle}\n\nStart here: ${assessUrl}`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
        <h2 style="color:#4f46e5">Assessment Invitation</h2>
        <p>${greeting}</p>
        <p>You have been invited to complete an assessment as part of the hiring process for:</p>
        <ul>
          <li><strong>Position:</strong> ${options.jobTitle}</li>
          <li><strong>Company:</strong> ${options.companyName}</li>
          <li><strong>Assessment:</strong> ${options.assessmentTitle}</li>
        </ul>
        <div style="text-align:center;margin:32px 0">
          <a href="${assessUrl}"
             style="background:#4f46e5;color:#fff;padding:12px 28px;border-radius:6px;
                    text-decoration:none;font-weight:bold;display:inline-block">
            Start Assessment
          </a>
        </div>
        <p style="color:#6b7280;font-size:13px">Or copy this link: ${assessUrl}</p>
      </div>`,
  }, options.companyId);
}

// ─── Shortlisted notification email ─────────────────────────────────────────
export async function sendShortlistedEmail(options: {
  to: string;
  candidateName?: string;
  jobTitle: string;
  companyName: string;
  companyId?: string;
  applicationId: string;
}): Promise<void> {
  const cfg = await loadSmtpConfig(options.companyId);
  const candidateAppUrl = cfg?.candidateAppUrl ?? process.env.CANDIDATE_APP_URL ?? "http://localhost:3000";

  // Generate a secure one-time token and persist it
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  await db.query(
    `INSERT INTO ai_interview_invitations (application_id, invite_token, expires_at, status)
     VALUES ($1, $2, $3, 'pending')
     ON CONFLICT (application_id) DO UPDATE
       SET invite_token = EXCLUDED.invite_token, expires_at = EXCLUDED.expires_at, status = 'pending'`,
    [options.applicationId, token, expiresAt]
  ).catch(() => {}); // non-fatal — fall back to appId link if table missing

  const portalUrl = `${candidateAppUrl}/interviews/ai-start?token=${token}`;
  const greeting = options.candidateName ? `Hi ${options.candidateName},` : "Hello,";

  await send({
    to: options.to,
    subject: `Great news! You've been shortlisted for ${options.jobTitle} at ${options.companyName}`,
    text: `${greeting}\n\nWe are pleased to inform you that you have been shortlisted for the ${options.jobTitle} position at ${options.companyName}.\n\nPlease click the link below to view the next steps and start your AI interview:\n\n${portalUrl}`,
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
        <h2 style="color:#4f46e5">You've been shortlisted!</h2>
        <p>${greeting}</p>
        <p>Congratulations! We are pleased to inform you that your application for the <strong>${options.jobTitle}</strong> position at <strong>${options.companyName}</strong> has been shortlisted.</p>
        <p>The next step in our process is an AI-powered interview. You can start this at your convenience by clicking the button below:</p>
        <div style="text-align:center;margin:32px 0">
          <a href="${portalUrl}"
             style="background:#4f46e5;color:#fff;padding:12px 28px;border-radius:6px;
                    text-decoration:none;font-weight:bold;display:inline-block">
            View Next Steps
          </a>
        </div>
        <p style="color:#6b7280;font-size:13px;text-align:center">Or copy this link: ${portalUrl}</p>
        <hr style="border:0;border-top:1px solid #e5e7eb;margin:32px 0" />
        <p style="color:#9ca3af;font-size:12px;text-align:center">Sent via ThiramAI Recruitment Platform</p>
      </div>`,
  }, options.companyId);
}

// ─── Test email ───────────────────────────────────────────────────────────────
export async function sendTestEmail(to: string): Promise<void> {
  await send({
    to,
    subject: "ThiramAI — SMTP test",
    text: "This is a test email from ThiramAI. Your SMTP configuration is working correctly.",
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
        <h2 style="color:#4f46e5">SMTP Test Successful</h2>
        <p>This is a test email from <strong>ThiramAI</strong>.</p>
        <p style="color:#16a34a;font-weight:bold">Your SMTP configuration is working correctly.</p>
      </div>`,
  });
}
