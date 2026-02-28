export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { verifyAndGetTotpSecret } from "@/lib/auth/totp";
import { getWebAuthnCredentials } from "@/lib/auth/webauthn";

export async function GET(req: NextRequest) {
  const sessionId = req.cookies.get("aegis_session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [totpSecret, webauthnCreds] = await Promise.all([
    verifyAndGetTotpSecret(session.userId),
    getWebAuthnCredentials(session.userId),
  ]);

  return NextResponse.json({
    totpEnrolled: totpSecret !== null,
    webauthnCredentials: webauthnCreds.map((c) => ({
      id: c.id,
      credentialId: c.credentialId,
      deviceName: c.deviceName,
      createdAt: c.createdAt,
    })),
  });
}
