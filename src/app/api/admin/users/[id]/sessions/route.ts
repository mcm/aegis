export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, listUserSessions, revokeSession } from "@/lib/auth/session";

async function requireAdmin() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) return null;
  return session;
}

// GET /api/admin/users/[id]/sessions — list sessions for a user
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const sessions = await listUserSessions(id);
  return NextResponse.json({ sessions });
}

// DELETE /api/admin/users/[id]/sessions — revoke all sessions for a user
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const sessions = await listUserSessions(id);
  await Promise.all(sessions.map((s) => revokeSession(s.id)));
  return NextResponse.json({ revoked: sessions.length });
}
