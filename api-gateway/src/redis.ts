/**
 * Redis client for api-gateway.
 * Used for JWT access-token blacklisting on logout.
 */

import Redis from "ioredis";
import { logger } from "./logger";

export const redis = new Redis(process.env.REDIS_URL || "redis://redis:6379", {
  // maxRetriesPerRequest: null is required if this instance is also shared
  // with BullMQ — keeping it here for consistency.
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
});

redis.on("error", (err) => {
  // Log but never crash — token blacklist is fail-open
  logger.warn("api-gateway Redis error", { error: err.message });
});

redis.connect().catch(() => {
  // Connection failure is non-fatal; blacklist check will be skipped
  logger.warn("api-gateway Redis: initial connect failed — blacklist disabled until reconnect");
});
