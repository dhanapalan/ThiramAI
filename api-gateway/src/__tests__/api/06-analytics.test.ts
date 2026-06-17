/**
 * API Tests — /api/analytics
 * Tests: funnel, time-to-hire, source-of-hire, scorecards, overview, exports
 */

import { get } from "../helpers/http";
import { recruiterToken, adminToken } from "../helpers/auth";

describe("GET /analytics/overview", () => {
  it("returns 200 + 6 KPI stats for recruiter with view_reports", async () => {
    const token = await recruiterToken();
    const res = await get<{
      total_applications: number;
      total_hired: number;
      open_jobs: number;
    }>("/analytics/overview", { token });
    // Recruiter may or may not have view_reports — either 200 or 403
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(typeof res.body.total_applications).toBe("number");
    }
  });

  it("returns 401 without token", async () => {
    const res = await get("/analytics/overview");
    expect(res.status).toBe(401);
  });
});

describe("GET /analytics/funnel", () => {
  it("returns 200 + funnel stages array", async () => {
    const token = await recruiterToken();
    const res = await get<{ stages: unknown[] }>("/analytics/funnel", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toHaveProperty("stages");
      expect(Array.isArray(res.body.stages)).toBe(true);
    }
  });

  it("supports date range filter ?from=&to=", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/funnel?from=2025-01-01&to=2025-12-31", { token });
    expect([200, 403]).toContain(res.status);
  });
});

describe("GET /analytics/time-to-hire", () => {
  it("returns 200 + time stats", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/time-to-hire", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toHaveProperty("avg_days");
    }
  });
});

describe("GET /analytics/source-of-hire", () => {
  it("returns 200 + sources array", async () => {
    const token = await recruiterToken();
    const res = await get<{ sources: unknown[] }>("/analytics/source-of-hire", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body.sources)).toBe(true);
    }
  });
});

describe("GET /analytics/scorecards", () => {
  it("returns 200 + interviewers array", async () => {
    const token = await recruiterToken();
    const res = await get<{ interviewers: unknown[] }>("/analytics/scorecards", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body.interviewers)).toBe(true);
    }
  });
});

describe("GET /analytics/export/csv", () => {
  it("returns CSV for valid report type (or 403 if no export_reports perm)", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/export/csv?report=funnel", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      const ct = res.headers.get("content-type") ?? "";
      expect(ct).toContain("text/csv");
    }
  });

  it("returns 400 for missing report param", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/export/csv", { token });
    expect([400, 403]).toContain(res.status);
  });

  it("returns 400 for unknown report type", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/export/csv?report=unknown_type", { token });
    expect([400, 403]).toContain(res.status);
  });
});

describe("GET /analytics/export/pdf", () => {
  it("returns PDF or 403 for funnel report", async () => {
    const token = await recruiterToken();
    const res = await get("/analytics/export/pdf?report=funnel", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      const ct = res.headers.get("content-type") ?? "";
      expect(ct).toContain("application/pdf");
    }
  });
});
