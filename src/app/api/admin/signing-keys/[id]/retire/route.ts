export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { retireSigningKey } from "@/lib/db/signing-keys";
import { logEvent, AuditEventType } from "@/lib/audit/log";

async function requireAdmin() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) return null;
  return session;
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const updated = await retireSigningKey(id);
  if (!updated) return NextResponse.json({ error: "Key not found" }, { status: 404 });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.SIGNING_KEY_RETIRED,
    outcome: "success",
    metadata: { keyId: updated.keyId },
  });

  return NextResponse.json({ success: true });
}
