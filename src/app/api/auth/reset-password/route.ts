export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { randomBytes, createHash } from "crypto";
import { getUserByEmail, setResetToken } from "@/lib/db/users";
import { sendPasswordReset } from "@/lib/email/resend";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { checkRateLimit } from "@/lib/security/rate-limit";

const TOKEN_TTL_MS = 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  let body: { email?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email) {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const rateEmail = await checkRateLimit("email", `reset:${email}`, 3, 900);
  const rateIp = await checkRateLimit("ip", `reset:${ip}`, 10, 900);

  if (!rateEmail.allowed || !rateIp.allowed) {
    return NextResponse.json({ ok: true });
  }

  const user = await getUserByEmail(email);
  if (!user) {
    return NextResponse.json({ ok: true });
  }

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  await setResetToken(user.id, tokenHash, expiresAt);

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;
  const resetUrl = `${baseUrl}/reset-password/${rawToken}`;

  await sendPasswordReset(email, resetUrl);

  await logEvent({
    userId: user.id,
    eventType: AuditEventType.PASSWORD_RESET_REQUESTED,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent") ?? undefined,
    outcome: "success",
    metadata: { email },
  });

  return NextResponse.json({ ok: true });
}
