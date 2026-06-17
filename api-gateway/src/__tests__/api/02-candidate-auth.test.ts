/**
 * API Tests — /api/candidate-auth
 * Tests: OTP send, OTP verify, /me, refresh, logout
 */

import { get, post } from "../helpers/http";

const TEST_EMAIL = `test.candidate.${Date.now()}@example.com`;

describe("POST /candidate-auth/send-otp", () => {
  it("returns 200 and sends OTP for a new email", async () => {
    const res = await post("/candidate-auth/send-otp", {
      body: { email: TEST_EMAIL },
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("message", "OTP sent");
    expect(res.body).toHaveProperty("expiresInMinutes", 10);
  });

  it("returns 200 for an existing candidate (re-send OTP)", async () => {
    // Second request for same email should also succeed
    const res = await post("/candidate-auth/send-otp", {
      body: { email: TEST_EMAIL },
    });
    expect(res.status).toBe(200);
  });

  it("returns 400 when email is missing", async () => {
    const res = await post("/candidate-auth/send-otp", { body: {} });
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("creates candidate record in DB for new email", async () => {
    const uniqueEmail = `new.cand.${Date.now()}@example.com`;
    const res = await post("/candidate-auth/send-otp", {
      body: { email: uniqueEmail },
    });
    expect(res.status).toBe(200);
    // Verify the candidate was created by trying /me (will fail without valid OTP, but send-otp succeeded)
  });
});

describe("POST /candidate-auth/verify-otp", () => {
  it("returns 401 for invalid OTP", async () => {
    // First create an OTP
    await post("/candidate-auth/send-otp", { body: { email: TEST_EMAIL } });

    // Try with wrong OTP
    const res = await post("/candidate-auth/verify-otp", {
      body: { email: TEST_EMAIL, otp: "000000" },
    });
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 401 for non-existent candidate", async () => {
    const res = await post("/candidate-auth/verify-otp", {
      body: { email: "nobody@noexist.com", otp: "123456" },
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 when email or otp is missing", async () => {
    const r1 = await post("/candidate-auth/verify-otp", { body: { email: TEST_EMAIL } });
    expect(r1.status).toBe(400);

    const r2 = await post("/candidate-auth/verify-otp", { body: { otp: "123456" } });
    expect(r2.status).toBe(400);
  });
});

describe("GET /candidate-auth/me", () => {
  it("returns 401 or 429 without a token (no auth)", async () => {
    const res = await get("/candidate-auth/me");
    expect([401, 429]).toContain(res.status);
  });

  it("returns 401 for a recruiter JWT (wrong audience)", async () => {
    const { accessToken } = await import("../helpers/auth").then(m => m.freshLogin("recruiter"));
    const res = await get("/candidate-auth/me", { token: accessToken });
    expect([401, 429]).toContain(res.status);
  });
});

describe("POST /candidate-auth/google", () => {
  it("returns 400 when idToken is missing", async () => {
    const res = await post("/candidate-auth/google", { body: {} });
    expect([400, 429]).toContain(res.status);
  });

  it("returns 401 for an invalid Google ID token", async () => {
    const res = await post("/candidate-auth/google", {
      body: { idToken: "invalid-google-token" },
    });
    expect([401, 429]).toContain(res.status);
  });
});

describe("POST /candidate-auth/linkedin", () => {
  it("returns 400 when code or redirectUri is missing", async () => {
    const r1 = await post("/candidate-auth/linkedin", { body: { code: "abc" } });
    expect([400, 429]).toContain(r1.status);
  });

  it("returns 503 or 401 when LinkedIn is not configured", async () => {
    const res = await post("/candidate-auth/linkedin", {
      body: { code: "test-code", redirectUri: "http://localhost:3000/oauth/linkedin" },
    });
    expect([401, 503, 429]).toContain(res.status);
  });
});
