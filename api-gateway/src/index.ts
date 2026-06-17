import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.join(__dirname, "../../.env") });

import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { ClientRequest, IncomingMessage } from "http";
import { logger } from "./logger";
import { requestLogger } from "./middleware/requestLogger";
import { startResumeParseWorker } from "./queues/resume-parse.queue";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { candidateAuthRouter } from "./routes/candidate-auth";
import { invitationsRouter } from "./routes/invitations";
import { rolesRouter } from "./routes/roles";
import { auditRouter } from "./routes/audit";
import { candidatePortalRouter } from "./routes/candidate-portal";
import { candidatesRouter } from "./routes/candidates";
import { jobAssessmentsRouter } from "./routes/job-assessments";
import { platformConfigRouter } from "./routes/platform-config";
import { authenticate, authenticateAny, authenticateCandidate, requireAnyPermission } from "./middleware/auth";
import { jobsRouter } from "./routes/jobs";
import { pipelineRouter } from "./routes/pipeline";
import { adminRouter } from "./routes/admin";
import { offerSignRouter } from "./routes/offer-sign";
import { bgvRouter } from "./routes/bgv";
import { analyticsRouter } from "./routes/analytics";
import { billingRouter } from "./routes/billing";
import { questionBanksRouter } from "./routes/question-banks";
import { bulkCandidatesRouter } from "./routes/bulk-candidates";


const app = express();
const PORT = process.env.PORT || 4000;

// --------------- Trust proxy (for accurate req.ip behind load balancer) ---------------
app.set("trust proxy", 1);

// --------------- Middleware ---------------
app.use(requestLogger as any);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        frameSrc: ["'none'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
    frameguard: { action: "deny" },
    noSniff: true,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  })
);

// Strict CORS — no wildcard fallback in production
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",").map(o => o.trim());
app.use(
  cors({
    origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: true,
  })
);

// Stripe webhook — capture raw body BEFORE JSON parsing so signature verification works
app.use("/api/billing/webhook", express.raw({ type: "application/json" }), (req: express.Request & { rawBody?: Buffer }, _res, next) => {
  req.rawBody = req.body as Buffer;
  next();
});

// Skip JSON body parsing for multipart uploads — preserve raw body stream for proxy
app.use((req, res, next) => {
  const ct = req.headers["content-type"] || "";
  if (ct.includes("multipart/form-data")) return next();
  // Already handled as raw for Stripe webhook
  if (req.path === "/api/billing/webhook") return next();
  express.json({ limit: "100kb" })(req, res, next);
});

// Skip rate limiting for automated test suites (x-test-token header must match env secret)
const TEST_RATE_KEY = process.env.TEST_RATE_LIMIT_KEY || "";
const skipForTests = (req: import("express").Request) =>
  TEST_RATE_KEY.length > 0 && req.headers["x-test-token"] === TEST_RATE_KEY;

// Global rate limit
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 2000,
    standardHeaders: true,
    legacyHeaders: false,
    skip: skipForTests,
  })
);

// Serve uploaded files (resumes, etc.) statically
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

// Stricter rate limits for auth-sensitive endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many auth requests, please try again later" },
  skip: skipForTests,
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many OTP requests, please try again later" },
  skip: skipForTests,
});

// Stricter limit for AI-heavy endpoints (LLM calls are expensive)
const aiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "AI endpoint rate limit exceeded. Please wait before retrying." },
  skip: skipForTests,
});

// --------------- Health check ---------------
app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});


// --------------- Auth & RBAC routes (handled locally) ---------------
app.use("/api/auth", authLimiter, authRouter);
app.use("/api/candidate-auth", otpLimiter, candidateAuthRouter);
app.use("/api/users", usersRouter);
app.use("/api/invitations", invitationsRouter);
app.use("/api/roles", rolesRouter);
app.use("/api/audit", auditRouter);
app.use("/api/candidate", candidatePortalRouter);
app.use("/api/config", platformConfigRouter);
app.use("/api/admin", adminRouter);
app.use("/api/job-assessments", jobAssessmentsRouter);
// Public offer signing (token-based, no JWT) — must be before authenticated pipeline proxy
app.use("/api/offers", offerSignRouter);

// --------------- Proxy body fix ---------------
// express.json() consumes the request stream before proxies can forward it.
// This handler re-writes the parsed body onto the proxy request.

const fixRequestBody = (proxyReq: ClientRequest, req: IncomingMessage & { body?: unknown; headers: Record<string, string | string[] | undefined> }) => {
  const ct = req.headers["content-type"] || "";
  // Skip multipart uploads — let the proxy stream the raw body
  if (typeof ct === "string" && ct.includes("multipart/form-data")) return;
  if (req.body && Object.keys(req.body as object).length > 0) {
    const bodyData = JSON.stringify(req.body);
    proxyReq.setHeader("Content-Type", "application/json");
    proxyReq.setHeader("Content-Length", Buffer.byteLength(bodyData));
    proxyReq.write(bodyData);
  }
};

// NOTE: Express strips the mount prefix from req.url before passing to proxy middleware.
// http-proxy-middleware v3 uses req.url as-is (already stripped by Express).
// Use pathRewrite "^" pattern to prepend service subpaths (e.g. { "^": "/interviews" }).

// ─── Candidate interview room access ───
app.use(
  "/api/candidate/interviews/room",
  authenticateAny,
  createProxyMiddleware({
    target: process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000",
    changeOrigin: true,
    pathRewrite: { "^": "/sessions/room" },
  })
);

// ─── Voice AI interview (questions, evaluate, report, TTS, STT, resume-score) ───
// Authenticated candidates can call these during an active interview session.
app.use(
  "/api/voice-interview",
  aiLimiter,
  authenticateAny,
  createProxyMiddleware({
    target: process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000",
    changeOrigin: true,
    pathRewrite: { "^": "/voice-interview" },
    on: { proxyReq: fixRequestBody },
  })
);

// ─── Session recordings (upload + playback) ───
// Candidates can upload chunks; recruiters can view/stream recordings.
app.use(
  "/api/recordings",
  createProxyMiddleware({
    target: process.env.RECORDING_SERVICE_URL || "http://recording-service:4009",
    changeOrigin: true,
    pathRewrite: { "^/api/recordings": "" },
    on: { proxyReq: fixRequestBody },
  })
);

// ─── Candidate proctoring events (POST only — event submission by candidates/extension) ───
// GET endpoints (status, timeline, risk scores) are restricted to admin/HR via /api/proctoring
app.use(
  "/api/candidate-proctoring",
  authenticateCandidate,
  (req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) => {
    if (req.method !== "POST") {
      return res.status(403).json({ error: "Proctoring data is not accessible to candidates" });
    }
    next();
  },
  createProxyMiddleware({
    target: process.env.PROCTORING_SERVICE_URL || "http://proctoring-services:8001",
    changeOrigin: true,
    pathRewrite: { "^/api/candidate-proctoring": "" },
    on: { proxyReq: fixRequestBody },
  })
);

// --------------- Proxy routes to domain microservices ---------------
app.use(
  "/api/companies",
  authenticate,
  createProxyMiddleware({
    target: process.env.COMPANY_SERVICE_URL || "http://company-service:4001",
    changeOrigin: true,
    on: { proxyReq: fixRequestBody },
  })
);

app.use("/api/jobs", jobsRouter);

// Bulk candidate addition
app.use("/api/candidates/bulk", authenticate, bulkCandidatesRouter);

app.use("/api/candidates", candidatesRouter);


app.use(
  "/api/resumes",
  authenticate,
  createProxyMiddleware({
    target: process.env.RESUME_SERVICE_URL || "http://resume-service:4004",
    changeOrigin: true,
    on: { proxyReq: fixRequestBody },
  })
);

// Proxy /api/pipeline/offers to pipeline-service (PDF generation, email)
app.use(
  "/api/pipeline/offers",
  authenticate,
  requireAnyPermission("view_pipeline", "manage_pipeline"),
  createProxyMiddleware({
    target: process.env.PIPELINE_SERVICE_URL || "http://pipeline-service:4006",
    changeOrigin: true,
    pathRewrite: { "^": "/offers" },
    on: { proxyReq: fixRequestBody },
  })
);

app.use("/api/pipeline", pipelineRouter);
app.use("/api/question-banks", questionBanksRouter);

app.use(
  "/api/parsing",
  authenticate,
  requireAnyPermission("view_candidates", "view_ai_results"),
  createProxyMiddleware({
    target: process.env.PARSING_SERVICE_URL || "http://parsing-service:4005",
    changeOrigin: true,
    pathRewrite: { "^": "/parse" },
    on: { proxyReq: fixRequestBody },
  })
);

// --------------- Proxy routes (forwarded to microservices) ---------------
app.use(
  "/api/interviews",
  authenticate,
  requireAnyPermission("schedule_interview", "conduct_interview", "view_interviews", "conduct_external_interview", "view_assigned_interviews", "edit_interview", "cancel_interview"),
  createProxyMiddleware({
    target: process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000",
    changeOrigin: true,
    pathRewrite: { "^": "/interviews" },
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/calendar",
  authenticate,
  requireAnyPermission("manage_availability", "view_calendar", "schedule_interview"),
  createProxyMiddleware({
    target: process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000",
    changeOrigin: true,
    pathRewrite: { "^": "/calendar" },
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/sessions",
  authenticate,
  requireAnyPermission("conduct_interview", "conduct_external_interview", "view_interviews"),
  createProxyMiddleware({
    target: process.env.INTERVIEW_SERVICE_URL || "http://interview-service:5000",
    changeOrigin: true,
    pathRewrite: { "^": "/sessions" },
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/notifications",
  authenticate,
  createProxyMiddleware({
    target: process.env.NOTIFICATION_SERVICE_URL || "http://notification-service:4007",
    changeOrigin: true,
    pathRewrite: { "^": "/notifications" },
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/jd",
  aiLimiter,
  authenticate,
  requireAnyPermission("create_job", "edit_job"),
  createProxyMiddleware({
    target: process.env.AI_SERVICE_URL || "http://ai-services:8000",
    changeOrigin: true,
    pathRewrite: (path) => `/jd${path}`,
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/ai",
  aiLimiter,
  authenticate,
  requireAnyPermission("view_ai_results", "trigger_ai_analysis"),
  createProxyMiddleware({
    target: process.env.AI_SERVICE_URL || "http://ai-services:8000",
    changeOrigin: true,
    on: { proxyReq: fixRequestBody },
  })
);

// ─── Candidate evaluation detail: GET /api/evaluation/:candidateId/:jobId ───
// Frontend expects: { final_score, resume_score, interview_score, recommendation,
//   effective_recommendation, strengths[], concerns[], suggested_next_step }
// ai-services stores this data in candidate_job_scores via GET /match/score/:c/:j
app.get(
  "/api/evaluation/:candidateId/:jobId",
  authenticate,
  requireAnyPermission("view_candidates", "view_ai_results"),
  async (req: import("express").Request, res: import("express").Response) => {
    const AI_URL = process.env.AI_SERVICE_URL || "http://ai-services:8000";
    const { candidateId, jobId } = req.params;
    try {
      const upstream = await fetch(
        `${AI_URL}/match/score/${candidateId}/${jobId}`
      );
      if (upstream.status === 404) {
        res.status(404).json({ error: "No evaluation found. Trigger scoring first." });
        return;
      }
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: "Upstream error" });
        return;
      }
      const score = await upstream.json() as Record<string, unknown>;
      const breakdown = (score.breakdown as Record<string, unknown>) ?? {};
      const claude    = (breakdown.claude_analysis as Record<string, unknown>) ?? {};
      const rec       = (claude.recommendation as string) || (score.recommendation as string) || "review";

      // Normalise strengths/concerns to string arrays
      const toArr = (v: unknown): string[] => {
        if (!v) return [];
        if (Array.isArray(v)) return v.filter(Boolean);
        const s = String(v).trim();
        return s ? [s] : [];
      };

      res.json({
        final_score:              score.overallScore ?? 0,
        resume_score:             score.overallScore ?? 0,
        interview_score:          0,
        recommendation:           rec,
        recommendation_label:     rec,
        override_recommendation:  null,
        effective_recommendation: rec,
        reasoning:                (claude.rationale as string) ?? "",
        strengths:                toArr(claude.strengths),
        concerns:                 toArr(claude.gaps),
        suggested_next_step:      null,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch evaluation" });
    }
  }
);

// ─── Resume scoring / rankings (ai-services /match/* endpoints) ───
// Frontend calls /api/evaluation/job/{jobId}/rankings
// ai-services exposes GET /match/{jobId}/rankings
app.use(
  "/api/evaluation",
  authenticate,
  requireAnyPermission("view_candidates", "view_ai_results"),
  createProxyMiddleware({
    target: process.env.AI_SERVICE_URL || "http://ai-services:8000",
    changeOrigin: true,
    pathRewrite: (path) => path.replace(/^\/job/, "/match"),
    on: { proxyReq: fixRequestBody },
  })
);

app.use(
  "/api/proctoring",
  authenticate,
  requireAnyPermission("view_proctoring", "manage_proctoring"),
  createProxyMiddleware({
    target: process.env.PROCTORING_SERVICE_URL || "http://proctoring-services:8001",
    changeOrigin: true,
  })
);


// BGV — handled locally (auth + permission checks inside bgvRouter)
app.use("/api/bgv", bgvRouter);

// Analytics — handled locally
app.use("/api/analytics", analyticsRouter);

// Billing & Subscriptions — handled locally
app.use("/api/billing", billingRouter);

// ─── Coding assessment — staff routes (tests, questions, execution) ───
app.use(
  "/api/coding",
  authenticate,
  requireAnyPermission("manage_assessments", "view_assessments"),
  createProxyMiddleware({
    target: process.env.CODING_SERVICE_URL || "http://coding-assessment-service:4008",
    changeOrigin: true,
  })
);

// ─── Coding assessment — candidate routes ───
app.use(
  "/api/candidate-coding",
  createProxyMiddleware({
    target: process.env.CODING_SERVICE_URL || "http://coding-assessment-service:4008",
    changeOrigin: true,
  })
);

// --------------- Queue workers ---------------
startResumeParseWorker();

// --------------- Start ---------------
app.listen(PORT, () => {
  logger.info(`API Gateway listening on port ${PORT}`);
});

export default app;
