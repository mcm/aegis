export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession, requiresReauth, listUserSessions, revokeSession } from "@/lib/auth/session";
import { getUserCredentials, updateUserPassword, getUserById } from "@/lib/db/users";
import { verifyPassword, hashPassword, checkBreached } from "@/lib/auth/password";
import { sendSecurityNotification } from "@/lib/email/resend";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(req: NextRequest) {
  const sessionId = req.cookies.get("aegis_session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (requiresReauth(session)) {
    return NextResponse.json({ error: "Re-authentication required. Please log out and log back in." }, { status: 401 });
  }

  // Rate limit: 5 password change attempts per user per minute
  const pwChangeRate = await checkRateLimit("email", `change-password:${session.userId}`, 5, 60);
  if (!pwChangeRate.allowed) {
    return NextResponse.json(
      { error: "Too many password change attempts. Please wait and try again." },
      { status: 429 }
    );
  }

  let body: { currentPassword?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { currentPassword, newPassword } = body;
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: "Current and new passwords are required" }, { status: 400 });
  }
  if (newPassword.length < 12) {
    return NextResponse.json({ error: "New password must be at least 12 characters" }, { status: 400 });
  }
  if (newPassword.length > 128) {
    return NextResponse.json({ error: "Password must be 128 characters or fewer" }, { status: 400 });
  }

  const credentials = await getUserCredentials(session.userId);
  if (!credentials) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const valid = await verifyPassword(currentPassword, credentials.passwordHash);
  if (!valid) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
    await logEvent({
      userId: session.userId,
      eventType: AuditEventType.PASSWORD_CHANGED,
      ipAddress: ip,
      outcome: "failure",
      metadata: { reason: "incorrect_current_password" },
    });
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
  }

  const breached = await checkBreached(newPassword);
  if (breached) {
    return NextResponse.json(
      { error: "This password has appeared in a data breach. Please choose a different password." },
      { status: 400 }
    );
  }

  const newHash = await hashPassword(newPassword);
  await updateUserPassword(session.userId, newHash);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

  const allSessions = await listUserSessions(session.userId);
  await Promise.all(
    allSessions.filter((s) => s.id !== sessionId).map((s) => revokeSession(s.id))
  );

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.PASSWORD_CHANGED,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent") ?? undefined,
    outcome: "success",
  });

  const user = await getUserById(session.userId);
  if (user) {
    await sendSecurityNotification(user.email, "Password Changed", {
      "IP Address": ip,
      Time: new Date().toISOString(),
    });
  }

  return NextResponse.json({ ok: true });
}
