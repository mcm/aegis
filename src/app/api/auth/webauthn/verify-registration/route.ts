export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession, requiresReauth } from "@/lib/auth/session";
import { verifyRegistrationForUser } from "@/lib/auth/webauthn";
import { logEvent, AuditEventType } from "@/lib/audit/log";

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

  let body: { deviceName?: string; response?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { deviceName, response } = body;
  if (!response) {
    return NextResponse.json({ error: "Missing response" }, { status: 400 });
  }

  try {
    const result = await verifyRegistrationForUser(
      session.userId,
      deviceName || "Security Key",
      response as Parameters<typeof verifyRegistrationForUser>[2]
    );

    if (result.verified) {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
      await logEvent({
        userId: session.userId,
        eventType: AuditEventType.MFA_ENROLLED,
        ipAddress: ip,
        userAgent: req.headers.get("user-agent"),
        outcome: "success",
        metadata: { method: "webauthn", credentialId: result.credentialId },
      });
    }

    return NextResponse.json({ verified: result.verified });
  } catch (err) {
    console.error("[webauthn] Registration verification failed:", err);
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}
