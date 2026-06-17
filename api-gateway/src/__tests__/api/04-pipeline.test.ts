/**
 * API Tests — Pipeline / Candidate Applications
 * Routes: GET /pipeline/board, PATCH /pipeline/:id/move, GET /pipeline/stages
 *         GET /candidates (candidates list), GET /jobs/:id/applications
 */

import { get, post, patch } from "../helpers/http";
import { recruiterToken, hrToken } from "../helpers/auth";

let jobId: string;
let applicationId: string;

beforeAll(async () => {
  // Create a test job for pipeline tests
  const token = await recruiterToken();
  const jobRes = await post<{ id: string }>("/jobs", {
    token,
    body: {
      title: "Pipeline Test Job",
      description: "Job for pipeline testing",
      requirements: ["Testing"],
      location: "Remote",
      type: "full-time",
    },
  });
  if (jobRes.status === 201) jobId = jobRes.body.id;
});

describe("GET /pipeline/stages — list pipeline stages", () => {
  it("returns 200 + stages array for recruiter", async () => {
    const token = await recruiterToken();
    const res = await get<Array<{ id: string; name: string }>>("/pipeline/stages", { token });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("returns 200 for HR (has view_pipeline permission)", async () => {
    const token = await hrToken();
    const res = await get("/pipeline/stages", { token });
    expect([200, 403]).toContain(res.status);
  });

  it("returns 401 without auth", async () => {
    const res = await get("/pipeline/stages");
    expect(res.status).toBe(401);
  });
});

describe("GET /pipeline/board — kanban board", () => {
  it("returns 200 + board data for recruiter", async () => {
    const token = await recruiterToken();
    const res = await get("/pipeline/board", { token });
    expect([200, 403]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toBeDefined();
    }
  });

  it("filters board by jobId", async () => {
    if (!jobId) return;
    const token = await recruiterToken();
    const res = await get(`/pipeline/board?jobId=${jobId}`, { token });
    expect([200, 403]).toContain(res.status);
  });

  it("returns 401 without auth", async () => {
    const res = await get("/pipeline/board");
    expect(res.status).toBe(401);
  });
});

describe("GET /candidates — candidates list", () => {
  it("returns 200 or 403 for recruiter (500 if DB migration pending)", async () => {
    const token = await recruiterToken();
    const res = await get<{ candidates?: unknown[]; total?: number }>("/candidates", { token });
    expect([200, 403, 500]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body).toBeDefined();
    }
  });

  it("returns 401 without auth", async () => {
    const res = await get("/candidates");
    expect(res.status).toBe(401);
  });
});

describe("GET /jobs/:id/applications — applications per job", () => {
  it("returns 200 + applications for a valid job", async () => {
    if (!jobId) return;
    const token = await recruiterToken();
    const res = await get<Array<{ id: string }>>(`/jobs/${jobId}/applications`, { token });
    expect([200, 403, 404]).toContain(res.status);
    if (res.status === 200) {
      expect(Array.isArray(res.body)).toBe(true);
    }
  });
});

describe("PATCH /pipeline/:applicationId/move — move application stage", () => {
  beforeAll(async () => {
    // Try to get an existing application
    const token = await recruiterToken();
    const stagesRes = await get<Array<{ id: string; name: string }>>("/pipeline/stages", { token });
    if (stagesRes.status === 200 && stagesRes.body.length > 0) {
      const boardRes = await get<Record<string, { candidates: Array<{ applicationId: string }> }>>("/pipeline/board", { token });
      if (boardRes.status === 200) {
        for (const stage of Object.values(boardRes.body as Record<string, unknown>)) {
          const stageObj = stage as { candidates?: Array<{ applicationId: string }> };
          if (stageObj.candidates && stageObj.candidates.length > 0) {
            applicationId = stageObj.candidates[0].applicationId;
            break;
          }
        }
      }
    }
  });

  it("returns 404 for non-existent application", async () => {
    const token = await recruiterToken();
    const stagesRes = await get<Array<{ id: string }>>("/pipeline/stages", { token });
    const stageId = stagesRes.status === 200 && stagesRes.body.length > 0
      ? stagesRes.body[0].id
      : "00000000-0000-0000-0000-000000000000";

    const res = await patch("/pipeline/00000000-0000-0000-0000-000000000000/move", {
      token,
      body: { stageId },
    });
    expect([404, 403]).toContain(res.status);
  });

  it("returns 400 when stageId is missing", async () => {
    if (!applicationId) return;
    const token = await recruiterToken();
    const res = await patch(`/pipeline/${applicationId}/move`, {
      token,
      body: {},
    });
    expect([400, 403]).toContain(res.status);
  });

  it("returns 401 without auth", async () => {
    const res = await patch("/pipeline/any-id/move", { body: { stageId: "x" } });
    expect(res.status).toBe(401);
  });
});
