/**
 * Auth helpers — get tokens for seeded test users.
 * Credentials match api-gateway/db/01-seed.sql
 */
import { post } from "./http";

export const USERS = {
  admin:     { email: "admin@acme.com",     password: "Admin@12345",     role: "admin" },
  recruiter: { email: "recruiter@acme.com", password: "Recruiter@12345", role: "recruiter" },
  hr:        { email: "hr@acme.com",        password: "Hr@12345",        role: "hr" },
} as const;

export const COMPANY_ID = "a0000000-0000-0000-0000-000000000001";

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string };
}

const ENV_KEYS: Record<keyof typeof USERS, string> = {
  admin:     "__TEST_ADMIN_TOKEN__",
  recruiter: "__TEST_RECRUITER_TOKEN__",
  hr:        "__TEST_HR_TOKEN__",
};

const tokenCache: Record<string, string> = {};

export async function getToken(role: keyof typeof USERS): Promise<string> {
  // 1. Use pre-fetched token from globalSetup if available
  const envToken = process.env[ENV_KEYS[role]];
  if (envToken) return envToken;

  // 2. Fallback: cache per test file
  if (tokenCache[role]) return tokenCache[role];

  const { email, password } = USERS[role];
  const res = await post<LoginResponse>("/auth/login", { body: { email, password } });
  if (res.status !== 200 || !res.body.accessToken) {
    throw new Error(`Login failed for ${role}: ${JSON.stringify(res.body)}`);
  }
  tokenCache[role] = res.body.accessToken;
  return res.body.accessToken;
}

/** Fresh login — used when the test itself revokes the token (logout tests) */
export async function freshLogin(role: keyof typeof USERS): Promise<LoginResponse> {
  const { email, password } = USERS[role];
  const res = await post<LoginResponse>("/auth/login", { body: { email, password } });
  if (res.status !== 200) throw new Error(`Login failed for ${role}: ${JSON.stringify(res.body)}`);
  return res.body;
}

export async function adminToken()     { return getToken("admin"); }
export async function recruiterToken() { return getToken("recruiter"); }
export async function hrToken()        { return getToken("hr"); }
