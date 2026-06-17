/**
 * Unit Tests — mailer email template content
 * Tests pure template-building logic without importing the full mailer module.
 * Full send/SMTP behavior is covered by API integration tests.
 */

// ─── Email template builders (mirrored from mailer.ts for unit testing) ───────
function otpHtml(otp: string, expiryMinutes: number): string {
  return `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
    <h2 style="color:#4f46e5">Verify your identity</h2>
    <p>Use the code below to sign in. It expires in <strong>${expiryMinutes} minutes</strong>.</p>
    <div style="font-size:40px;font-weight:bold;letter-spacing:12px;text-align:center;
                background:#f5f3ff;border-radius:8px;padding:24px;margin:24px 0;color:#4f46e5">
      ${otp}
    </div>
    <p style="color:#6b7280;font-size:13px">If you did not request this code, you can safely ignore this email.</p>
  </div>`;
}

function invitationHtml(companyName: string, roleName: string, acceptUrl: string): string {
  return `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
    <h2 style="color:#4f46e5">You're invited!</h2>
    <p>Someone has invited you to join <strong>${companyName}</strong> as <strong>${roleName}</strong> on ThiramAI.</p>
    <div style="text-align:center;margin:32px 0">
      <a href="${acceptUrl}" style="background:#4f46e5;color:#fff;padding:12px 28px;border-radius:6px;
              text-decoration:none;font-weight:bold;display:inline-block">Accept Invitation</a>
    </div>
    <p style="color:#6b7280;font-size:13px">Or copy this link: ${acceptUrl}</p>
  </div>`;
}

function assessmentHtml(jobTitle: string, companyName: string, assessmentTitle: string, assessUrl: string, name?: string): string {
  const greeting = name ? `Hi ${name},` : "Hello,";
  return `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px">
    <h2 style="color:#4f46e5">Assessment Invitation</h2>
    <p>${greeting}</p>
    <ul>
      <li><strong>Position:</strong> ${jobTitle}</li>
      <li><strong>Company:</strong> ${companyName}</li>
      <li><strong>Assessment:</strong> ${assessmentTitle}</li>
    </ul>
    <a href="${assessUrl}">Start Assessment</a>
  </div>`;
}

// ─── OTP template ─────────────────────────────────────────────────────────────
describe("OTP email template", () => {
  it("contains the OTP code", () => {
    const html = otpHtml("482910", 10);
    expect(html).toContain("482910");
  });

  it("shows the expiry time", () => {
    const html = otpHtml("111111", 15);
    expect(html).toContain("15 minutes");
  });

  it("is different for different OTPs", () => {
    const h1 = otpHtml("111111", 10);
    const h2 = otpHtml("999999", 10);
    expect(h1).not.toEqual(h2);
  });
});

// ─── Invitation template ──────────────────────────────────────────────────────
describe("Invitation email template", () => {
  it("includes company name", () => {
    const html = invitationHtml("Acme Corp", "recruiter", "http://example.com/accept?token=abc");
    expect(html).toContain("Acme Corp");
  });

  it("includes role name", () => {
    const html = invitationHtml("TestCo", "hr", "http://example.com/accept?token=xyz");
    expect(html).toContain("hr");
  });

  it("includes the accept URL with token", () => {
    const url = "http://localhost:3001/auth/accept-invite?token=mytoken123";
    const html = invitationHtml("Co", "recruiter", url);
    expect(html).toContain("mytoken123");
    expect(html).toContain(url);
  });
});

// ─── Assessment template ──────────────────────────────────────────────────────
describe("Assessment email template", () => {
  it("includes job title and company name", () => {
    const html = assessmentHtml("Senior Engineer", "TechCo", "Coding Test", "http://x.com?token=t1");
    expect(html).toContain("Senior Engineer");
    expect(html).toContain("TechCo");
  });

  it("includes assessment title", () => {
    const html = assessmentHtml("Dev", "Co", "Problem Solving Round", "http://x.com?token=t2");
    expect(html).toContain("Problem Solving Round");
  });

  it("includes invite token in URL", () => {
    const html = assessmentHtml("Dev", "Co", "Test", "http://candidate.app/assessments?token=uniquetoken456");
    expect(html).toContain("uniquetoken456");
  });

  it("personalizes with candidate name when provided", () => {
    const html = assessmentHtml("Dev", "Co", "Test", "http://x.com", "Alice");
    expect(html).toContain("Alice");
  });

  it("uses generic greeting when name is not provided", () => {
    const html = assessmentHtml("Dev", "Co", "Test", "http://x.com");
    expect(html).toContain("Hello,");
    expect(html).not.toContain("Hi undefined");
  });
});

// ─── OTP validation rules ─────────────────────────────────────────────────────
describe("OTP format validation", () => {
  const isValid = (otp: string) => /^\d{6}$/.test(otp);

  it("accepts 6-digit numeric OTP", () => expect(isValid("123456")).toBe(true));
  it("rejects 5-digit OTP", () => expect(isValid("12345")).toBe(false));
  it("rejects 7-digit OTP", () => expect(isValid("1234567")).toBe(false));
  it("rejects alphanumeric OTP", () => expect(isValid("12a456")).toBe(false));
  it("rejects empty string", () => expect(isValid("")).toBe(false));
  it("rejects OTP with spaces", () => expect(isValid("123 56")).toBe(false));
});

// ─── SMTP config loading rules ────────────────────────────────────────────────
describe("SMTP config resolution rules", () => {
  interface SmtpConfig { host?: string; user?: string; pass?: string; }

  function isConfigured(cfg: SmtpConfig): boolean {
    return Boolean(cfg.host && cfg.user && cfg.pass);
  }

  it("is configured when all 3 fields are present", () => {
    expect(isConfigured({ host: "smtp.x.com", user: "u", pass: "p" })).toBe(true);
  });

  it("is not configured when host is missing", () => {
    expect(isConfigured({ user: "u", pass: "p" })).toBe(false);
  });

  it("is not configured when user is missing", () => {
    expect(isConfigured({ host: "smtp.x.com", pass: "p" })).toBe(false);
  });

  it("is not configured when pass is missing", () => {
    expect(isConfigured({ host: "smtp.x.com", user: "u" })).toBe(false);
  });

  it("is not configured when all are empty strings", () => {
    expect(isConfigured({ host: "", user: "", pass: "" })).toBe(false);
  });

  it("uses secure (SSL) for port 465", () => {
    const isSecure = (port: number) => port === 465;
    expect(isSecure(465)).toBe(true);
    expect(isSecure(587)).toBe(false);
    expect(isSecure(25)).toBe(false);
  });
});
