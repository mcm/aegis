export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import {
  getUserCredentialsByResetToken,
  clearResetToken,
  getUserById,
  updateUserPassword,
} from "@/lib/db/users";
import { hashPassword, checkBreached } from "@/lib/auth/password";
import { listUserSessions, revokeSession } from "@/lib/auth/session";
import { sendSecurityNotification } from "@/lib/email/resend";
import { logEvent, AuditEventType } from "@/lib/audit/log";

export async function POST(req: NextRequest) {
  let body: { token?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { token, password } = body;
  if (!token || !password) {
    return NextResponse.json({ error: "Token and password are required" }, { status: 400 });
  }
  if (password.length < 12) {
    return NextResponse.json({ error: "Password must be at least 12 characters" }, { status: 400 });
  }
  if (password.length > 128) {
    return NextResponse.json({ error: "Password must be 128 characters or fewer" }, { status: 400 });
  }

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const credential = await getUserCredentialsByResetToken(tokenHash);

  if (!credential) {
    return NextResponse.json({ error: "Invalid or expired reset token" }, { status: 400 });
  }

  const breached = await checkBreached(password);
  if (breached) {
    return NextResponse.json(
      { error: "This password has appeared in a data breach. Please choose a different password." },
      { status: 400 }
    );
  }

  const newHash = await hashPassword(password);
  await updateUserPassword(credential.userId, newHash);
  await clearResetToken(credential.userId);

  const sessions = await listUserSessions(credential.userId);
  await Promise.all(sessions.map((s) => revokeSession(s.id)));

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

  await logEvent({
    userId: credential.userId,
    eventType: AuditEventType.PASSWORD_RESET_COMPLETED,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent") ?? undefined,
    outcome: "success",
  });

  const user = await getUserById(credential.userId);
  if (user) {
    await sendSecurityNotification(user.email, "Password Reset Completed", {
      "IP Address": ip,
      Time: new Date().toISOString(),
    });
  }

  return NextResponse.json({ ok: true });
}
