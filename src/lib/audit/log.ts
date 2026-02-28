import { getDb } from "../db/client";
import { auditEvents } from "../db/schema";

export const AuditEventType = {
  LOGIN_SUCCESS: "auth.login.success",
  LOGIN_FAILURE: "auth.login.failure",
  LOGOUT: "auth.logout",
  MFA_CHALLENGE: "auth.mfa.challenge",
  MFA_SUCCESS: "auth.mfa.success",
  MFA_FAILURE: "auth.mfa.failure",
  MFA_ENROLLED: "auth.mfa.enrolled",
  MFA_REMOVED: "auth.mfa.removed",
  PASSWORD_CHANGED: "user.password.changed",
  PASSWORD_RESET_REQUESTED: "user.password.reset_requested",
  PASSWORD_RESET_COMPLETED: "user.password.reset_completed",
  SESSION_CREATED: "session.created",
  SESSION_REVOKED: "session.revoked",
  TOKEN_GRANTED: "oidc.token.granted",
  TOKEN_REVOKED: "oidc.token.revoked",
  CONSENT_GRANTED: "oidc.consent.granted",
  USER_CREATED: "admin.user.created",
  USER_UPDATED: "admin.user.updated",
  USER_DISABLED: "admin.user.disabled",
  USER_DELETED: "admin.user.deleted",
  GROUP_CREATED: "admin.group.created",
  GROUP_UPDATED: "admin.group.updated",
  GROUP_DELETED: "admin.group.deleted",
  CLIENT_CREATED: "admin.client.created",
  CLIENT_UPDATED: "admin.client.updated",
  CLIENT_DELETED: "admin.client.deleted",
  RATE_LIMIT_HIT: "security.rate_limit",
  ACCOUNT_LOCKED: "security.account_locked",
  ACCOUNT_UNLOCKED: "security.account_unlocked",
  SIGNING_KEY_GENERATED: "admin.signing_key.generated",
  SIGNING_KEY_RETIRED: "admin.signing_key.retired",
} as const;

export type AuditEventTypeValue = (typeof AuditEventType)[keyof typeof AuditEventType];

export interface LogEventParams {
  userId?: string | null;
  eventType: AuditEventTypeValue | string;
  ipAddress?: string | null;
  userAgent?: string | null;
  outcome: "success" | "failure";
  metadata?: Record<string, unknown> | null;
}

/**
 * Write an audit event to the database. Failures are logged to stderr but never thrown,
 * so a logging failure cannot disrupt a request.
 *
 * Usage: `await logEvent({ userId, eventType: AuditEventType.LOGIN_SUCCESS, ... })`
 */
export async function logEvent(params: LogEventParams): Promise<void> {
  try {
    const db = getDb();
    await db.insert(auditEvents).values({
      userId: params.userId ?? null,
      eventType: params.eventType,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      outcome: params.outcome,
      metadata: params.metadata ?? null,
    });
  } catch (err) {
    console.error("[audit] Failed to log event:", err);
  }
}
