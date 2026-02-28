import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession, requiresReauth, listUserSessions, revokeSession } from "@/lib/auth/session";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ConfirmRevokeSession } from "./confirm-revoke-session";

async function revokeSessionAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session) redirect("/login");

  if (requiresReauth(session)) redirect("/portal/login?reason=reauth");

  const targetSessionId = formData.get("sessionId") as string;
  if (targetSessionId && targetSessionId !== sessionId) {
    await revokeSession(targetSessionId);
  }

  revalidatePath("/account/sessions");
  redirect("/account/sessions?success=Session+revoked");
}

interface SearchParams {
  success?: string;
}

export default async function AccountSessionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session) redirect("/login");

  const sp = await searchParams;
  const sessions = await listUserSessions(session.userId);

  // Sort: current session first, then by last activity (most recent first)
  const sorted = [...sessions].sort((a, b) => {
    if (a.id === sessionId) return -1;
    if (b.id === sessionId) return 1;
    return new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime();
  });

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold mb-6">Active Sessions</h1>

      {sp.success && (
        <Alert variant="success" className="mb-4">
          <AlertDescription>{decodeURIComponent(sp.success)}</AlertDescription>
        </Alert>
      )}

      <p className="text-muted-foreground text-sm mb-6">
        You have {sessions.length} active session{sessions.length !== 1 ? "s" : ""}.
        Sessions expire after 8 hours of inactivity or 24 hours total.
      </p>

      <div className="flex flex-col gap-3">
        {sorted.map((s) => {
          const isCurrent = s.id === sessionId;
          return (
            <div
              key={s.id}
              className={cn(
                "rounded-lg border bg-card p-4 flex justify-between items-start gap-4",
                isCurrent && "border-l-4 border-l-primary"
              )}
            >
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium">{s.ipAddress ?? "Unknown IP"}</span>
                  {isCurrent && (
                    <Badge>Current</Badge>
                  )}
                </div>
                <div className="text-sm text-muted-foreground mb-1">
                  {s.userAgent ? s.userAgent.substring(0, 80) + (s.userAgent.length > 80 ? "..." : "") : "Unknown browser"}
                </div>
                <div className="text-xs text-muted-foreground">
                  Created: {new Date(s.createdAt).toLocaleString()} &nbsp;&bull;&nbsp;
                  Last active: {new Date(s.lastActivity).toLocaleString()} &nbsp;&bull;&nbsp;
                  Expires: {new Date(s.absoluteExpiry).toLocaleString()}
                </div>
              </div>
              {!isCurrent && (
                <ConfirmRevokeSession sessionId={s.id} action={revokeSessionAction} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
