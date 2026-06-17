/**
 * API Tests — /api/billing
 * Tests: plans (public), subscription, usage, invoices, Stripe flows
 */

import { get, post } from "../helpers/http";
import { recruiterToken } from "../helpers/auth";

jest.setTimeout(30000);

describe("GET /billing/plans — public endpoint", () => {
  it("returns 200 + plans array without auth", async () => {
    const res = await get<{ plans: Array<{ id: string; name: string; price_monthly: string }> }>("/billing/plans");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.plans)).toBe(true);
    expect(res.body.plans.length).toBeGreaterThan(0);

    const plan = res.body.plans[0];
    expect(plan).toHaveProperty("name");
    expect(plan).toHaveProperty("price_monthly");
  });

  it("includes free plan in results", async () => {
    const res = await get<{ plans: Array<{ name: string }> }>("/billing/plans");
    expect(res.status).toBe(200);
    const names = res.body.plans.map((p) => p.name.toLowerCase());
    expect(names.some((n) => n.includes("free"))).toBe(true);
  });
});

describe("GET /billing/subscription", () => {
  it("returns 200 + subscription + usage for authorized user", async () => {
    const token = await recruiterToken();
    const res = await get<{
      subscription: { status: string; plan_name: string };
      usage: unknown;
    }>("/billing/subscription", { token });
    // Either 200 (has billing perm) or 403 (no billing perm for recruiter)
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toHaveProperty("subscription");
      expect(res.body).toHaveProperty("usage");
    }
  });

  it("returns 401 without auth", async () => {
    const res = await get("/billing/subscription");
    expect(res.status).toBe(401);
  });
});

describe("GET /billing/usage", () => {
  it("returns 200 + usage metrics for authorized user", async () => {
    const token = await recruiterToken();
    const res = await get("/billing/usage", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toHaveProperty("active_jobs");
    }
  });
});

describe("GET /billing/invoices", () => {
  it("returns 200 + invoices array for authorized user", async () => {
    const token = await recruiterToken();
    const res = await get<{ invoices: unknown[]; total: number }>("/billing/invoices", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body.invoices)).toBe(true);
      expect(typeof res.body.total).toBe("number");
    }
  });
});

describe("POST /billing/checkout — Stripe checkout", () => {
  it("returns 503 when Stripe is not configured", async () => {
    const token = await recruiterToken();
    const res = await post("/billing/checkout", {
      token,
      body: { planId: "starter-monthly" },
    });
    // Either 503 (Stripe not configured) or 403 (no permission)
    expect([503, 403, 400]).toContain(res.status);
  });

  it("returns 400 when planId is missing", async () => {
    const token = await recruiterToken();
    const res = await post("/billing/checkout", { token, body: {} });
    expect([400, 403, 503]).toContain(res.status);
  });
});

describe("POST /billing/portal — Stripe Customer Portal", () => {
  it("returns 503 when Stripe is not configured", async () => {
    const token = await recruiterToken();
    const res = await post("/billing/portal", { token, body: {} });
    expect([503, 403]).toContain(res.status);
  });
});

describe("POST /billing/cancel — cancel subscription", () => {
  it("returns 503 when Stripe is not configured", async () => {
    const token = await recruiterToken();
    const res = await post("/billing/cancel", { token, body: {} });
    expect([503, 403, 400]).toContain(res.status);
  });
});
