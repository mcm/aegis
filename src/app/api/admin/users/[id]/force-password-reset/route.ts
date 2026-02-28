export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { getUserById, setResetToken } from "@/lib/db/users";
import { sendPasswordReset } from "@/lib/email/resend";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { randomBytes, createHash } from "crypto";

async function requireAdmin() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) return null;
  return session;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const user = await getUserById(id);
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await setResetToken(user.id, tokenHash, expiresAt);

  const baseUrl = process.env.OIDC_ISSUER ?? `http://localhost:${process.env.PORT ?? 3000}`;
  const resetUrl = `${baseUrl}/reset-password/${rawToken}`;
  await sendPasswordReset(user.email, resetUrl);

  await logEvent({
    userId: admin.userId,
    eventType: AuditEventType.PASSWORD_RESET_REQUESTED,
    outcome: "success",
    metadata: { targetUserId: id, adminInitiated: true },
  });

  return NextResponse.json({ success: true });
}
