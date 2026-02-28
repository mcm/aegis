export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { listSigningKeys } from "@/lib/db/signing-keys";
import { generateNewSigningKey } from "@/lib/security/keys";
import { logEvent, AuditEventType } from "@/lib/audit/log";

async function requireAdmin() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) return null;
  return session;
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const keys = await listSigningKeys();
  const safeKeys = keys.map(({ encryptedPrivateKey: _omit, ...rest }) => rest);
  return NextResponse.json({ keys: safeKeys });
}

export async function POST() {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const newKey = await generateNewSigningKey();
  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.SIGNING_KEY_GENERATED,
    outcome: "success",
    metadata: { keyId: newKey.keyId },
  });

  const { encryptedPrivateKey: _omit, ...safeKey } = newKey;
  return NextResponse.json({ key: safeKey }, { status: 201 });
}
