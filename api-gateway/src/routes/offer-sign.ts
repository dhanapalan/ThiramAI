/**
 * Public offer-signing proxy — no authentication required.
 * These routes are accessed by candidates via a one-time signing token
 * embedded in the offer email link.
 *
 * Mounts at: /api/offers
 * Proxies to: pipeline-service /offers/sign/:token (GET/POST/PDF)
 */
import { Router } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { ClientRequest, IncomingMessage } from "http";

const router = Router();

const fixBody = (
  proxyReq: ClientRequest,
  req: IncomingMessage & { body?: unknown }
) => {
  if (req.body && Object.keys(req.body as object).length > 0) {
    const data = JSON.stringify(req.body);
    proxyReq.setHeader("Content-Type", "application/json");
    proxyReq.setHeader("Content-Length", Buffer.byteLength(data));
    proxyReq.write(data);
  }
};

router.use(
  "/sign",
  createProxyMiddleware({
    target:
      process.env.PIPELINE_SERVICE_URL || "http://pipeline-service:4006",
    changeOrigin: true,
    pathRewrite: { "^/sign": "/offers/sign" },
    on: { proxyReq: fixBody },
  })
);

export { router as offerSignRouter };
