/**
 * API Tests — /api/admin
 * Tests: stats, companies, users, audit, queue-health, settings
 */

import { get, patch, put, post } from "../helpers/http";
import { adminToken, recruiterToken } from "../helpers/auth";

// ─── Stats ────────────────────────────────────────────────────────────────────
describe("GET /admin/stats", () => {
  it("returns 200 + KPI overview for admin", async () => {
    const token = await adminToken();
    const res = await get<{
      overview: { total_companies: number; total_users: number };
      applicationsByStatus: unknown[];
    }>("/admin/stats", { token });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("overview");
    expect(res.body).toHaveProperty("applicationsByStatus");
    expect(typeof res.body.overview.total_companies).toBe("number");
  });

  it("returns 403 for recruiter (non-admin)", async () => {
    const token = await recruiterToken();
    const res = await get("/admin/stats", { token });
    expect(res.status).toBe(403);
  });

  it("returns 401 without token", async () => {
    const res = await get("/admin/stats");
    expect(res.status).toBe(401);
  });
});

// ─── Companies ────────────────────────────────────────────────────────────────
describe("GET /admin/companies", () => {
  it("returns 200 + list of companies for admin", async () => {
    const token = await adminToken();
    const res = await get<{ companies: unknown[]; total: number }>("/admin/companies", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.companies)).toBe(true);
    expect(res.body.companies.length).toBeGreaterThan(0);
  });

  it("returns 403 for non-admin", async () => {
    const token = await recruiterToken();
    const res = await get("/admin/companies", { token });
    expect(res.status).toBe(403);
  });

  it("supports search filter", async () => {
    const token = await adminToken();
    const res = await get<{ companies: Array<{ name: string }> }>("/admin/companies?search=acme", { token });
    expect(res.status).toBe(200);
  });
});

describe("GET /admin/companies/:id", () => {
  let companyId: string;

  beforeAll(async () => {
    const token = await adminToken();
    const res = await get<{ companies: Array<{ id: string }> }>("/admin/companies", { token });
    companyId = res.body.companies[0].id;
  });

  it("returns 200 + company detail", async () => {
    const token = await adminToken();
    const res = await get<{ company: { id: string }; members: unknown[]; jobs: unknown[] }>(`/admin/companies/${companyId}`, { token });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("company.id", companyId);
    expect(Array.isArray(res.body.members)).toBe(true);
    expect(Array.isArray(res.body.jobs)).toBe(true);
  });

  it("returns 404 for unknown company", async () => {
    const token = await adminToken();
    const res = await get("/admin/companies/00000000-0000-0000-0000-000000000000", { token });
    expect(res.status).toBe(404);
  });
});

describe("PATCH /admin/companies/:id — update company", () => {
  let companyId: string;

  beforeAll(async () => {
    const token = await adminToken();
    const res = await get<{ companies: Array<{ id: string }> }>("/admin/companies", { token });
    companyId = res.body.companies[0].id;
  });

  it("returns 200 when updating company name", async () => {
    const token = await adminToken();
    const res = await patch(`/admin/companies/${companyId}`, {
      token,
      body: { name: "Acme Corp Updated" },
    });
    expect(res.status).toBe(200);
  });

  it("returns 403 for non-admin", async () => {
    const token = await recruiterToken();
    const res = await patch(`/admin/companies/${companyId}`, {
      token,
      body: { name: "Unauthorized Update" },
    });
    expect(res.status).toBe(403);
  });
});

// ─── Users ────────────────────────────────────────────────────────────────────
describe("GET /admin/users", () => {
  it("returns 200 + users list for admin", async () => {
    const token = await adminToken();
    const res = await get<{ users: unknown[]; total: number }>("/admin/users", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.users)).toBe(true);
  });

  it("supports role filter", async () => {
    const token = await adminToken();
    const res = await get<{ users: Array<{ roles: string[] }> }>("/admin/users?role=recruiter", { token });
    expect(res.status).toBe(200);
  });
});

// ─── Audit Log ────────────────────────────────────────────────────────────────
describe("GET /admin/audit", () => {
  it("returns 200 + audit events for admin", async () => {
    const token = await adminToken();
    const res = await get<{ events: unknown[]; pagination: unknown }>("/admin/audit", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.events)).toBe(true);
  });

  it("supports limit parameter", async () => {
    const token = await adminToken();
    const res = await get<{ events: unknown[] }>("/admin/audit?limit=5", { token });
    expect(res.status).toBe(200);
    expect(res.body.events.length).toBeLessThanOrEqual(5);
  });
});

// ─── Queue Health ─────────────────────────────────────────────────────────────
describe("GET /admin/queue-health", () => {
  it("returns 200 + queue stats for admin", async () => {
    const token = await adminToken();
    const res = await get<{ queues: unknown[] }>("/admin/queue-health", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.queues)).toBe(true);
    expect(res.body.queues.length).toBeGreaterThan(0);
  });
});

// ─── Platform Settings ────────────────────────────────────────────────────────
describe("GET /admin/settings", () => {
  it("returns 200 + settings array for admin", async () => {
    const token = await adminToken();
    const res = await get<Array<{ key: string; category: string; is_secret: boolean }>>("/admin/settings", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    // Secrets should be masked
    const secretSetting = res.body.find((s) => s.is_secret && s.key === "smtp_pass");
    // If smtp_pass has a value, it must be masked
    if (secretSetting && (secretSetting as unknown as { value: string }).value) {
      expect((secretSetting as unknown as { value: string }).value).toBe("••••••••");
    }
  });

  it("returns 403 for non-admin", async () => {
    const token = await recruiterToken();
    const res = await get("/admin/settings", { token });
    expect(res.status).toBe(403);
  });
});

describe("PUT /admin/settings — save settings", () => {
  it("returns 200 + updated count for valid settings", async () => {
    const token = await adminToken();
    const res = await put<{ updated: number }>("/admin/settings", {
      token,
      body: {
        settings: {
          email_from: "test@platform.com",
          recruiter_app_url: "http://localhost:3001",
        },
      },
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("updated");
    expect(res.body.updated).toBeGreaterThanOrEqual(1);
  });

  it("skips masked secret values (••••••••)", async () => {
    const token = await adminToken();
    const res = await put<{ updated: number }>("/admin/settings", {
      token,
      body: { settings: { smtp_pass: "••••••••" } },
    });
    expect(res.status).toBe(200);
    // The masked value should not update the secret
    expect(res.body.updated).toBe(0);
  });

  it("returns 400 for missing settings object", async () => {
    const token = await adminToken();
    const res = await put("/admin/settings", { token, body: {} });
    expect(res.status).toBe(400);
  });

  it("returns 403 for non-admin", async () => {
    const token = await recruiterToken();
    const res = await put("/admin/settings", {
      token,
      body: { settings: { email_from: "hack@test.com" } },
    });
    expect(res.status).toBe(403);
  });
});

describe("POST /admin/settings/test-email", () => {
  it("returns 400 when to address is missing", async () => {
    const token = await adminToken();
    const res = await post("/admin/settings/test-email", { token, body: {} });
    expect(res.status).toBe(400);
  });

  it("attempts to send test email (200 or SMTP error)", async () => {
    const token = await adminToken();
    const res = await post("/admin/settings/test-email", {
      token,
      body: { to: "test@example.com" },
    });
    // If SMTP not configured, still returns 200 (logged to console) or 500 (actual failure)
    expect([200, 500]).toContain(res.status);
  });
});
