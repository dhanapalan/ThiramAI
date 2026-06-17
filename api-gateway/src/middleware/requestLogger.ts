/**
 * Request Logger Middleware
 *
 * Attaches a unique X-Request-Id to every request and logs
 * method / path / status / duration on response finish.
 */

import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { logger } from "../logger";

export interface RequestWithId extends Request {
  requestId: string;
}

export function requestLogger(
  req: RequestWithId,
  res: Response,
  next: NextFunction
): void {
  req.requestId = randomUUID();
  res.setHeader("X-Request-Id", req.requestId);

  const start = Date.now();

  res.on("finish", () => {
    const durationMs = Date.now() - start;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";

    logger[level]("HTTP", {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs,
      ip: req.ip,
      userAgent: req.headers["user-agent"],
    });
  });

  next();
}
