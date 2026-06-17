/**
 * Jest globalSetup — runs once before all test suites.
 * Logs in all test users and stores tokens in process.env so
 * all test files can read them without making repeated login calls.
 */

const BASE = process.env.API_URL ?? "http://localhost:4000/api";

// Must match TEST_RATE_LIMIT_KEY in docker-compose / server env
const TEST_RATE_KEY = process.env.TEST_RATE_LIMIT_KEY ?? "api-test-bypass-key-dev";

const USERS = {
  admin:     { email: "admin@acme.com",     password: "Admin@12345" },
  recruiter: { email: "recruiter@acme.com", password: "Recruiter@12345" },
  hr:        { email: "hr@acme.com",        password: "Hr@12345" },
};

async function login(email: string, password: string): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-token": TEST_RATE_KEY },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { accessToken?: string };
    return body.accessToken ?? null;
  } catch {
    return null;
  }
}

export default async function globalSetup() {
  const adminToken     = await login(USERS.admin.email,     USERS.admin.password);
  const recruiterToken = await login(USERS.recruiter.email, USERS.recruiter.password);
  const hrToken        = await login(USERS.hr.email,        USERS.hr.password);

  if (!adminToken || !recruiterToken || !hrToken) {
    console.warn(
      "[globalSetup] Could not pre-fetch tokens — API may not be running. " +
      "API tests will attempt individual logins (may hit rate limiter)."
    );
    return;
  }

  // Share via env vars — available to all Jest workers
  process.env.__TEST_ADMIN_TOKEN__     = adminToken;
  process.env.__TEST_RECRUITER_TOKEN__ = recruiterToken;
  process.env.__TEST_HR_TOKEN__        = hrToken;
  process.env.TEST_RATE_LIMIT_KEY      = TEST_RATE_KEY;

  console.log("[globalSetup] Tokens pre-fetched for: admin, recruiter, hr");
}
