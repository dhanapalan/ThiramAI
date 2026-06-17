/**
 * Claude-powered email content generator.
 *
 * Uses Claude to produce personalized, engaging interview invite emails.
 * Falls back to a polished static template if the API key is absent or the
 * call fails — so email delivery is never blocked by AI availability.
 */

import Anthropic from "@anthropic-ai/sdk";
import { Pool } from "pg";
import { logger } from "./logger";

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "";
const CLAUDE_MODEL      = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";

// ─── Candidate + job context passed to Claude ───────────────────────────────

export interface InviteContext {
  candidateName:  string;
  jobTitle:       string;
  companyName:    string;
  overallScore:   number;           // 0–100
  strengths:      string;           // from Claude holistic analysis
  companyId:      string;
  interviewType:  "ai_voice" | "human";
  roomUrl:        string;           // full CTA link to interview room
  expiresAt:      string;           // ISO date — invite expiry
  durationMins:   number;           // expected interview length
}

// ─── Email output ────────────────────────────────────────────────────────────

export interface InviteEmail {
  subject: string;
  html:    string;
  text:    string;         // plain-text fallback
}

// ─── Claude-generated content ────────────────────────────────────────────────

async function generateWithClaude(ctx: InviteContext, apiKey: string): Promise<{ subject: string; intro: string; bodyParagraph: string; closingLine: string }> {
  const client = new Anthropic({ apiKey });

  const prompt = `You are a friendly but professional recruiter at ${ctx.companyName}.
Write a warm, concise interview invitation email for a shortlisted candidate.

Candidate: ${ctx.candidateName}
Role: ${ctx.jobTitle}
Company: ${ctx.companyName}
Interview type: ${ctx.interviewType === "ai_voice" ? "AI-powered voice interview (conversational, ~${ctx.durationMins} minutes)" : `Panel interview (~${ctx.durationMins} minutes)`}
Candidate strengths identified: ${ctx.strengths || "strong technical background"}

Write:
1. A punchy email subject line (max 70 chars, no generic phrases like "Congratulations")
2. A warm opening paragraph (2-3 sentences) — acknowledge their application, mention shortlisting
3. A body paragraph (3-4 sentences) explaining:
   - What the ${ctx.interviewType === "ai_voice" ? "AI voice interview" : "interview"} involves
   - How long it takes (~${ctx.durationMins} minutes)
   - What to expect (conversational, no trick questions, chance to discuss experience)
   - The link expires on ${new Date(ctx.expiresAt).toDateString()}
4. A confident, encouraging closing line (1 sentence)

Return ONLY valid JSON (no markdown):
{
  "subject": "...",
  "intro": "...",
  "bodyParagraph": "...",
  "closingLine": "..."
}`;

  const message = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 600,
    messages: [{ role: "user", content: prompt }],
  });

  let raw = (message.content[0] as { type: string; text: string }).text.trim();
  if (raw.includes("```")) {
    raw = raw.split("```")[1].split("```")[0].trim();
    if (raw.startsWith("json")) raw = raw.slice(4).trim();
  }
  return JSON.parse(raw);
}

// ─── Static fallback template ────────────────────────────────────────────────

function staticTemplate(ctx: InviteContext): { subject: string; intro: string; bodyParagraph: string; closingLine: string } {
  const isAi = ctx.interviewType === "ai_voice";
  return {
    subject: `${ctx.companyName} — Next Step for ${ctx.jobTitle}`,
    intro:
      `We have reviewed your application for the ${ctx.jobTitle} role at ${ctx.companyName} and ` +
      `we are pleased to invite you to the next stage of our selection process.`,
    bodyParagraph:
      `${isAi
        ? `This stage is an AI-powered voice interview — a conversational, ~${ctx.durationMins}-minute session where you'll discuss your experience and approach to real-world scenarios. There are no trick questions; it's simply a chance for us to learn more about you.`
        : `This stage is a ${ctx.durationMins}-minute panel interview where you will meet members of our team and discuss your background and approach to the role.`
      } Please use the link below to begin. The link is valid until ${new Date(ctx.expiresAt).toDateString()}.`,
    closingLine: "We look forward to speaking with you and wish you the very best.",
  };
}

// ─── HTML builder ────────────────────────────────────────────────────────────

function buildHtml(ctx: InviteContext, parts: ReturnType<typeof staticTemplate>): string {
  const isAi = ctx.interviewType === "ai_voice";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${parts.subject}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:36px 40px;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">
                ${ctx.companyName}
              </h1>
              <p style="margin:6px 0 0;color:#c7d2fe;font-size:14px;">
                ${ctx.jobTitle} — Interview Invitation
              </p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px;">
              <p style="margin:0 0 16px;font-size:16px;color:#111827;">
                Dear <strong>${ctx.candidateName}</strong>,
              </p>
              <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#374151;">
                ${parts.intro}
              </p>
              <p style="margin:0 0 28px;font-size:15px;line-height:1.65;color:#374151;">
                ${parts.bodyParagraph}
              </p>

              ${isAi ? `
              <!-- AI Interview info box -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f3ff;border-radius:10px;margin-bottom:28px;">
                <tr>
                  <td style="padding:20px 24px;">
                    <p style="margin:0 0 10px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#6d28d9;">
                      🤖 About Your AI Interview
                    </p>
                    <ul style="margin:0;padding:0 0 0 20px;font-size:14px;color:#4b5563;line-height:1.8;">
                      <li>Conversational voice format — speak naturally</li>
                      <li>~${ctx.durationMins} minutes, at your own pace</li>
                      <li>Covers technical knowledge, past experience &amp; problem-solving</li>
                      <li>No preparation required — just be yourself</li>
                      <li>Works on desktop or mobile browser</li>
                    </ul>
                  </td>
                </tr>
              </table>
              ` : ""}

              <!-- CTA Button -->
              <table cellpadding="0" cellspacing="0" style="margin:0 auto 28px;">
                <tr>
                  <td align="center" style="background:#4f46e5;border-radius:8px;">
                    <a href="${ctx.roomUrl}"
                       style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;letter-spacing:0.2px;">
                      ${isAi ? "Start AI Interview →" : "Join Interview →"}
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Expiry notice -->
              <p style="margin:0 0 28px;font-size:13px;color:#9ca3af;text-align:center;">
                Link expires on <strong style="color:#6b7280;">${new Date(ctx.expiresAt).toDateString()}</strong>
              </p>

              <p style="margin:0;font-size:15px;line-height:1.65;color:#374151;">
                ${parts.closingLine}
              </p>
              <p style="margin:20px 0 0;font-size:15px;color:#374151;">
                Best regards,<br />
                <strong>Talent Acquisition Team</strong><br />
                <span style="color:#6b7280;">${ctx.companyName}</span>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f9fafb;padding:20px 40px;border-top:1px solid #e5e7eb;">
              <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;line-height:1.6;">
                This invitation was generated automatically by our AI-powered hiring platform.<br />
                If you believe you received this in error, please ignore this email.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildText(ctx: InviteContext, parts: ReturnType<typeof staticTemplate>): string {
  const isAi = ctx.interviewType === "ai_voice";
  return [
    `${ctx.companyName} — ${ctx.jobTitle} Interview Invitation`,
    "",
    `Dear ${ctx.candidateName},`,
    "",
    parts.intro,
    "",
    parts.bodyParagraph,
    "",
    ...(isAi ? [
      "About your AI Interview:",
      "• Conversational voice format — speak naturally",
      `• ~${ctx.durationMins} minutes at your own pace`,
      "• Covers technical knowledge, experience & problem-solving",
      "• No preparation required",
      "",
    ] : []),
    `Join here: ${ctx.roomUrl}`,
    `Link expires: ${new Date(ctx.expiresAt).toDateString()}`,
    "",
    parts.closingLine,
    "",
    "Best regards,",
    "Talent Acquisition Team",
    ctx.companyName,
  ].join("\n");
}

// ─── Public API ──────────────────────────────────────────────────────────────

export async function generateInviteEmail(ctx: InviteContext, db: Pool): Promise<InviteEmail> {
  let parts: ReturnType<typeof staticTemplate>;

  // Attempt to fetch company-specific AI settings
  let activeApiKey = ANTHROPIC_API_KEY;
  try {
    const { rows } = await db.query(
      `SELECT ai_settings FROM company_settings WHERE company_id = $1`,
      [ctx.companyId]
    );
    if (rows[0]?.ai_settings?.anthropic_api_key) {
      activeApiKey = rows[0].ai_settings.anthropic_api_key;
    }
  } catch (err) {
    logger.warn(`Failed to fetch AI settings for company ${ctx.companyId}`, err);
  }

  if (activeApiKey) {
    try {
      parts = await generateWithClaude(ctx, activeApiKey);
      logger.info(`Claude generated invite email for ${ctx.candidateName} (Company: ${ctx.companyId})`);
    } catch (err) {
      logger.warn("Claude email generation failed, using static template", err);
      parts = staticTemplate(ctx);
    }
  } else {
    parts = staticTemplate(ctx);
  }

  return {
    subject: parts.subject,
    html:    buildHtml(ctx, parts),
    text:    buildText(ctx, parts),
  };
}
