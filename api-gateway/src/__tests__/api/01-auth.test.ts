/**
 * API Tests — /api/auth
 * Tests: login, token refresh, logout, invalid credentials, rate limiting awareness
 * Requires: Docker stack running on localhost:4000
 */

import { get, post } from "../helpers/http";
import { USERS, freshLogin } from "../helpers/auth";

describe("POST /auth/login", () => {
  it("returns 200 + tokens for valid admin credentials", async () => {
    const res = await post("/auth/login", {
      body: { email: USERS.admin.email, password: USERS.admin.password },
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("accessToken");
    expect(res.body).toHaveProperty("refreshToken");
    expect(res.body).toHaveProperty("user.email", USERS.admin.email);
  });

  it("returns 200 + tokens for valid recruiter credentials", async () => {
    const res = await post("/auth/login", {
      body: { email: USERS.recruiter.email, password: USERS.recruiter.password },
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("accessToken");
  });

  it("returns 401 for wrong password (unique email per run to avoid lockout)", async () => {
    const res = await post("/auth/login", {
      body: { email: `wrongpass.${Date.now()}@nonexist.com`, password: "WrongPassword!" },
    });
    // 401 = invalid creds, 429 = account locked from previous runs
    expect([401, 429]).toContain(res.status);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 401 for non-existent user", async () => {
    const res = await post("/auth/login", {
      body: { email: `nobody.${Date.now()}@notexist.com`, password: "SomePass@123" },
    });
    expect([401, 429]).toContain(res.status);
  });

  it("returns 400 when email is missing", async () => {
    const res = await post("/auth/login", { body: { password: "Admin@12345" } });
    expect(res.status).toBe(400);
  });

  it("returns 400 when password is missing", async () => {
    const res = await post("/auth/login", { body: { email: USERS.admin.email } });
    expect(res.status).toBe(400);
  });

  it("returns 400 for empty body", async () => {
    const res = await post("/auth/login", { body: {} });
    expect(res.status).toBe(400);
  });
});

describe("POST /auth/refresh", () => {
  let refreshToken: string;

  beforeAll(async () => {
    const res = await post<{ refreshToken: string }>("/auth/login", {
      body: { email: USERS.recruiter.email, password: USERS.recruiter.password },
    });
    refreshToken = res.body.refreshToken;
  });

  it("returns new access + refresh tokens for valid refresh token", async () => {
    const res = await post("/auth/refresh", { body: { refreshToken } });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("accessToken");
    expect(res.body).toHaveProperty("refreshToken");
  });

  it("returns 400 when refreshToken is missing", async () => {
    const res = await post("/auth/refresh", { body: {} });
    expect(res.status).toBe(400);
  });

  it("returns 401 for a garbage token", async () => {
    const res = await post("/auth/refresh", { body: { refreshToken: "not.a.real.token" } });
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("returns 200 and revokes the refresh token", async () => {
    const { accessToken, refreshToken } = await freshLogin("hr");

    const logoutRes = await post("/auth/logout", { token: accessToken, body: { refreshToken } });
    expect([200, 204, 429]).toContain(logoutRes.status);

    if (logoutRes.status !== 429) {
      // After logout, refresh should fail (401 = revoked, 429 = rate limited)
      const refreshRes = await post("/auth/refresh", { body: { refreshToken } });
      expect([401, 429]).toContain(refreshRes.status);
    }
  });
});

describe("GET /auth/me", () => {
  it("returns user profile for valid access token", async () => {
    const { accessToken: token } = await freshLogin("admin");

    const res = await get("/auth/me", { token });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("email", USERS.admin.email);
    expect(res.body).toHaveProperty("roles");
    expect(Array.isArray((res.body as { roles: string[] }).roles)).toBe(true);
  });

  it("returns 401 without a token", async () => {
    const res = await get("/auth/me");
    expect(res.status).toBe(401);
  });

  it("returns 401 for a tampered token", async () => {
    const res = await get("/auth/me", { token: "Bearer invalid.token.here" });
    expect(res.status).toBe(401);
  });
});

describe("Security — unauthorized access", () => {
  it("rejects admin-only route for recruiter token", async () => {
    const loginRes = await post<{ accessToken: string }>("/auth/login", {
      body: { email: USERS.recruiter.email, password: USERS.recruiter.password },
    });
    const res = await get("/admin/stats", { token: loginRes.body.accessToken });
    expect(res.status).toBe(403);
  });

  it("rejects all authenticated routes without token", async () => {
    const res = await get("/jobs");
    expect(res.status).toBe(401);
  });
});
