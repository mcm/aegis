import { randomBytes } from "crypto";
import Redis from "ioredis";
import { logEvent, AuditEventType } from "../audit/log";

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

export interface Session {
  id: string;
  userId: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;       // ISO string
  lastActivity: string;    // ISO string
  absoluteExpiry: string;  // ISO string (createdAt + 24h)
  groups: string[];        // user's groups
}

const IDLE_TTL_SECONDS = 8 * 60 * 60;    // 8 hours
const ABSOLUTE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function sessionKey(sessionId: string): string {
  return `session:${sessionId}`;
}

function userSessionsKey(userId: string): string {
  return `user:sessions:${userId}`;
}

/**
 * Create a new SSO session for a user and store it in Redis.
 * Returns the session ID, which should be placed in the `aegis_session` cookie.
 * Sessions expire after 8 hours of inactivity or 24 hours absolute.
 */
export async function createSession(
  userId: string,
  metadata: { ipAddress: string; userAgent: string },
  groups: string[]
): Promise<string> {
  const redis = getRedis();
  const sessionId = randomBytes(32).toString("hex");
  const now = new Date();
  const absoluteExpiry = new Date(now.getTime() + ABSOLUTE_TTL_MS);

  const session: Session = {
    id: sessionId,
    userId,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    createdAt: now.toISOString(),
    lastActivity: now.toISOString(),
    absoluteExpiry: absoluteExpiry.toISOString(),
    groups,
  };

  const key = sessionKey(sessionId);
  await redis.setex(key, IDLE_TTL_SECONDS, JSON.stringify(session));
  await redis.sadd(userSessionsKey(userId), sessionId);

  await logEvent({
    userId,
    eventType: AuditEventType.SESSION_CREATED,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    outcome: "success",
    metadata: { sessionId },
  });

  return sessionId;
}

/**
 * Retrieve a session by ID. Returns null if the session does not exist or has expired.
 * Enforces the absolute TTL even if the Redis key is still present.
 */
export async function getSession(sessionId: string): Promise<Session | null> {
  const redis = getRedis();
  const data = await redis.get(sessionKey(sessionId));
  if (!data) return null;

  const session: Session = JSON.parse(data);

  // Check absolute expiry
  if (new Date(session.absoluteExpiry).getTime() < Date.now()) {
    await redis.del(sessionKey(sessionId));
    if (session.userId) {
      await redis.srem(userSessionsKey(session.userId), sessionId);
    }
    return null;
  }

  return session;
}

/**
 * Update the lastActivity timestamp and reset the idle TTL on an existing session.
 * Call this on each authenticated request to implement sliding expiration.
 */
export async function refreshSession(sessionId: string): Promise<void> {
  const redis = getRedis();
  const session = await getSession(sessionId);
  if (!session) return;

  session.lastActivity = new Date().toISOString();
  await redis.setex(sessionKey(sessionId), IDLE_TTL_SECONDS, JSON.stringify(session));
}

/**
 * Permanently delete a session (logout). Also removes the session from the user's
 * session set and writes a SESSION_REVOKED audit event.
 */
export async function revokeSession(sessionId: string): Promise<void> {
  const redis = getRedis();
  const session = await getSession(sessionId);

  await redis.del(sessionKey(sessionId));

  if (session) {
    await redis.srem(userSessionsKey(session.userId), sessionId);

    await logEvent({
      userId: session.userId,
      eventType: AuditEventType.SESSION_REVOKED,
      ipAddress: session.ipAddress,
      outcome: "success",
      metadata: { sessionId },
    });
  }
}

/**
 * Return all active sessions for a user, filtering out any that have expired.
 */
export async function listUserSessions(userId: string): Promise<Session[]> {
  const redis = getRedis();
  const sessionIds = await redis.smembers(userSessionsKey(userId));

  const sessions = await Promise.all(sessionIds.map((id) => getSession(id)));
  return sessions.filter((s): s is Session => s !== null);
}

/**
 * Returns true if the session has been idle for more than 5 minutes.
 * Used to gate sensitive operations that require re-authentication.
 */
export function requiresReauth(session: Session): boolean {
  const idleMs = Date.now() - new Date(session.lastActivity).getTime();
  return idleMs > 5 * 60 * 1000; // 5 minutes
}
