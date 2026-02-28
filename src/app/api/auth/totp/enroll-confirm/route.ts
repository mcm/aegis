export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { verifyCode, enrollTotp } from "@/lib/auth/totp";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import Redis from "ioredis";

let redisClient: Redis | null = null;
function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

export async function POST(req: NextRequest) {
  const sessionId = req.cookies.get("aegis_session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { code?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { code } = body;
  if (!code) {
    return NextResponse.json({ error: "Code is required" }, { status: 400 });
  }

  const redis = getRedis();
  const secret = await redis.get(`totp:enroll:${session.userId}`);
  if (!secret) {
    return NextResponse.json({ error: "Enrollment session expired. Please start again." }, { status: 400 });
  }

  const valid = verifyCode(secret, code);
  if (!valid) {
    return NextResponse.json({ error: "Invalid code. Please try again." }, { status: 400 });
  }

  await enrollTotp(session.userId, secret);
  await redis.del(`totp:enroll:${session.userId}`);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.MFA_ENROLLED,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
    outcome: "success",
    metadata: { method: "totp" },
  });

  return NextResponse.json({ ok: true });
}
