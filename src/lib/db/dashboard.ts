import { getDb } from "./client";
import { auditEvents, users } from "./schema";
import { sql, gte, eq, and, count } from "drizzle-orm";

export interface DashboardMetrics {
  totalActiveUsers: number;
  totalDisabledUsers: number;
  totalUsers: number;
  loginVolume24h: number;
  loginVolume7d: number;
  loginVolume30d: number;
  failedAttempts24h: number;
  mfaAdoptionCount: number;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const db = getDb();
  const now = new Date();
  const ago24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const ago7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const ago30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    activeUsers,
    disabledUsers,
    totalUsers,
    logins24h,
    logins7d,
    logins30d,
    failures24h,
    mfaUsers,
  ] = await Promise.all([
    db.select({ count: count() }).from(users).where(eq(users.status, "active")),
    db.select({ count: count() }).from(users).where(eq(users.status, "disabled")),
    db.select({ count: count() }).from(users),
    db.select({ count: count() }).from(auditEvents).where(and(eq(auditEvents.eventType, "auth.login.success"), gte(auditEvents.createdAt, ago24h))),
    db.select({ count: count() }).from(auditEvents).where(and(eq(auditEvents.eventType, "auth.login.success"), gte(auditEvents.createdAt, ago7d))),
    db.select({ count: count() }).from(auditEvents).where(and(eq(auditEvents.eventType, "auth.login.success"), gte(auditEvents.createdAt, ago30d))),
    db.select({ count: count() }).from(auditEvents).where(and(eq(auditEvents.eventType, "auth.login.failure"), gte(auditEvents.createdAt, ago24h))),
    db.execute(sql`SELECT COUNT(DISTINCT user_id) as cnt FROM (SELECT user_id FROM totp_credentials UNION SELECT user_id FROM webauthn_credentials) mfa_users`),
  ]);

  return {
    totalActiveUsers: activeUsers[0]?.count ?? 0,
    totalDisabledUsers: disabledUsers[0]?.count ?? 0,
    totalUsers: totalUsers[0]?.count ?? 0,
    loginVolume24h: logins24h[0]?.count ?? 0,
    loginVolume7d: logins7d[0]?.count ?? 0,
    loginVolume30d: logins30d[0]?.count ?? 0,
    failedAttempts24h: failures24h[0]?.count ?? 0,
    mfaAdoptionCount: Number((mfaUsers.rows?.[0] as { cnt: string })?.cnt ?? 0),
  };
}
