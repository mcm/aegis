import Redis from "ioredis";
import { logEvent, AuditEventType } from "../audit/log";

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

const LOCKOUT_THRESHOLD = 10;
const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const LOCKOUT_TTL_SECONDS = 2 * 60 * 60;    // 2 hours (key auto-cleanup)

interface LockoutData {
  failureCount: number;
  lockedUntil?: string; // ISO string
}

function lockoutKey(email: string): string {
  return `lockout:${email}`;
}

export interface LockoutCheckResult {
  locked: boolean;
  remainingMinutes?: number;
}

/**
 * Check whether a user account is currently locked due to too many failed login attempts.
 * If the lock period has expired, it is automatically cleared.
 */
export async function checkLockout(email: string): Promise<LockoutCheckResult> {
  const redis = getRedis();
  const data = await redis.get(lockoutKey(email));

  if (!data) {
    return { locked: false };
  }

  const lockout: LockoutData = JSON.parse(data);

  if (!lockout.lockedUntil) {
    return { locked: false };
  }

  const lockedUntil = new Date(lockout.lockedUntil).getTime();
  const now = Date.now();

  if (now >= lockedUntil) {
    // Lock has expired — clear it
    await redis.del(lockoutKey(email));
    return { locked: false };
  }

  const remainingMs = lockedUntil - now;
  const remainingMinutes = Math.ceil(remainingMs / (60 * 1000));

  return { locked: true, remainingMinutes };
}

/**
 * Record a failed login attempt. Locks the account for 30 minutes after 10 consecutive failures.
 * The lockout counter key auto-expires in Redis after 2 hours.
 */
export async function recordFailure(email: string): Promise<void> {
  const redis = getRedis();
  const key = lockoutKey(email);

  const data = await redis.get(key);
  const lockout: LockoutData = data ? JSON.parse(data) : { failureCount: 0 };

  lockout.failureCount += 1;

  if (lockout.failureCount >= LOCKOUT_THRESHOLD) {
    const lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
    lockout.lockedUntil = lockedUntil;

    await logEvent({
      eventType: AuditEventType.ACCOUNT_LOCKED,
      outcome: "failure",
      metadata: { email, failureCount: lockout.failureCount, lockedUntil },
    });
  }

  await redis.setex(key, LOCKOUT_TTL_SECONDS, JSON.stringify(lockout));
}

/**
 * Clear the failure counter for an email address after a successful login.
 */
export async function clearFailures(email: string): Promise<void> {
  const redis = getRedis();
  await redis.del(lockoutKey(email));
}
