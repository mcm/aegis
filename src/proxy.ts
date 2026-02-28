import { NextRequest, NextResponse } from "next/server";

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const sessionCookie = req.cookies.get("aegis_session")?.value;

  if (!sessionCookie) {
    if (
      pathname.startsWith("/admin") ||
      pathname.startsWith("/account")
    ) {
      return NextResponse.redirect(new URL("/portal/login", req.url));
    }
    return NextResponse.next();
  }

  // Call internal Node.js API route to validate session (avoids ioredis in edge runtime).
  // Use localhost directly to avoid routing through any external reverse proxy.
  const port = process.env.PORT || "3000";
  const baseUrl = `http://localhost:${port}`;
  let valid = false;
  let groups: string[] = [];

  try {
    const resp = await fetch(
      `${baseUrl}/api/session/validate?sessionId=${encodeURIComponent(sessionCookie)}`
    );
    if (resp.ok) {
      const data = await resp.json();
      valid = data.valid === true;
      groups = Array.isArray(data.groups) ? data.groups : [];
    }
  } catch {
    // If validation fails due to network error, deny access to protected routes
    if (pathname.startsWith("/admin") || pathname.startsWith("/account")) {
      return NextResponse.redirect(new URL("/portal/login", req.url));
    }
    return NextResponse.next();
  }

  if (!valid) {
    if (pathname.startsWith("/admin") || pathname.startsWith("/account")) {
      return NextResponse.redirect(new URL("/portal/login", req.url));
    }
    return NextResponse.next();
  }

  // Admin group check
  if (pathname.startsWith("/admin") && !groups.includes("admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.next();
}

export default middleware;

export const config = {
  matcher: ["/admin/:path*", "/account/:path*"],
};
