import Redis from "ioredis";
import { logEvent, AuditEventType } from "../audit/log";

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
}

/**
 * Check and increment a sliding-window rate limit counter in Redis.
 *
 * @param type     Dimension to limit on: "email" (per email address) or "ip" (per IP)
 * @param key      The specific email address or IP address
 * @param limit    Maximum number of allowed requests in the window
 * @param windowSec  Window duration in seconds
 *
 * Returns `allowed: false` and logs an audit event when the limit is exceeded.
 */
export async function checkRateLimit(
  type: "email" | "ip",
  key: string,
  limit: number,
  windowSec: number
): Promise<RateLimitResult> {
  const redis = getRedis();
  const redisKey = `ratelimit:${type}:${key}`;

  const count = await redis.incr(redisKey);

  // First request in window — set expiry
  if (count === 1) {
    await redis.expire(redisKey, windowSec);
  }

  if (count > limit) {
    await logEvent({
      eventType: AuditEventType.RATE_LIMIT_HIT,
      outcome: "failure",
      metadata: { type, key, count, limit, windowSec },
    });
    return { allowed: false, remaining: 0 };
  }

  return { allowed: true, remaining: limit - count };
}
