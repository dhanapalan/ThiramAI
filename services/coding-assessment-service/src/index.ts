import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.join(__dirname, "../../.env") });

import express from "express";
import cors from "cors";
import { Pool } from "pg";
import Redis from "ioredis";
import { logger } from "./logger";
import { authenticate, authenticateCandidate, requireAnyPermission } from "./middleware/auth";
import { testsRouter } from "./routes/tests";
import { questionsRouter } from "./routes/questions";
import { executionRouter } from "./routes/execution";
import { candidateRouter } from "./routes/candidate";

const app = express();
const PORT = process.env.PORT || 4008;

export const db = new Pool({
  connectionString: process.env.DATABASE_URL || "postgresql://postgres:postgres@postgres:5432/hiring_platform",
});

export const redis = new Redis(process.env.REDIS_URL || "redis://redis:6379");

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",").map((o) => o.trim());
// Strict CORS — no wildcard fallback in production
app.use(cors({ origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : false, credentials: true }));
app.use(express.json({ limit: "1mb" }));

// Health
app.get("/health", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "ok", service: "coding-assessment-service" });
  } catch {
    res.status(503).json({ status: "degraded" });
  }
});

// ─── Staff routes (recruiters, managers, engineers) ───
app.use("/tests", authenticate, requireAnyPermission("manage_assessments", "view_assessments"), testsRouter);
app.use("/questions", authenticate, requireAnyPermission("manage_assessments"), questionsRouter);

// ─── Code execution (used by both staff and candidates) ───
app.use("/execute", executionRouter);

// ─── Candidate routes (candidate JWT) ───
app.use("/candidate", authenticateCandidate, candidateRouter);

app.listen(PORT, () => {
  logger.info(`Coding Assessment Service listening on port ${PORT}`);
});
