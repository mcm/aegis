export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import Redis from "ioredis";

let redisClient: Redis | null = null;
function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

export async function GET(req: NextRequest) {
  // Require admin session
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const clientId = req.nextUrl.searchParams.get("clientId");
  if (!clientId) {
    return NextResponse.json({ secret: null });
  }

  // Get and delete (one-time read)
  const redis = getRedis();
  const secret = await redis.get(`flash:secret:${clientId}`);
  if (secret) {
    await redis.del(`flash:secret:${clientId}`);
  }

  return NextResponse.json({ secret: secret ?? null });
}
