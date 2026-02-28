export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession, requiresReauth } from "@/lib/auth/session";
import { removeWebAuthnCredential } from "@/lib/auth/webauthn";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { getUserCredentials } from "@/lib/db/users";
import { verifyPassword } from "@/lib/auth/password";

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

  let body: { credentialId?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { credentialId, password } = body;
  if (!credentialId) {
    return NextResponse.json({ error: "credentialId is required" }, { status: 400 });
  }

  if (!password) {
    return NextResponse.json({ error: "Current password required" }, { status: 400 });
  }

  const credentials = await getUserCredentials(session.userId);
  if (!credentials) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const valid = await verifyPassword(password, credentials.passwordHash);
  if (!valid) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 401 });
  }

  await removeWebAuthnCredential(session.userId, credentialId);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.MFA_REMOVED,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
    outcome: "success",
    metadata: { method: "webauthn", credentialId },
  });

  return NextResponse.json({ ok: true });
}
