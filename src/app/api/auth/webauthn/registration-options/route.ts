export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/users";
import { generateRegistrationOptionsForUser } from "@/lib/auth/webauthn";

export async function GET(req: NextRequest) {
  const sessionId = req.cookies.get("aegis_session")?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getUserById(session.userId);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  try {
    const options = await generateRegistrationOptionsForUser({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    });
    return NextResponse.json(options);
  } catch (err) {
    console.error("[webauthn] Failed to generate registration options:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
