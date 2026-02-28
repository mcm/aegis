import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

export default async function ManagementLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");

  const session = await getSession(sessionId);
  if (!session) redirect("/login");

  const isAdmin = session.groups?.includes("admin");

  return (
    <div className="min-h-screen bg-background">
      <nav className="bg-[oklch(0.205_0_0)] text-white px-6 py-3 flex items-center gap-6">
        <span className="font-bold text-lg tracking-tight">Aegis</span>
        {isAdmin && (
          <>
            <a href="/admin/dashboard" className="text-sm text-white/90 hover:text-white no-underline">Dashboard</a>
            <a href="/admin/users" className="text-sm text-white/90 hover:text-white no-underline">Users</a>
            <a href="/admin/groups" className="text-sm text-white/90 hover:text-white no-underline">Groups</a>
            <a href="/admin/applications" className="text-sm text-white/90 hover:text-white no-underline">Applications</a>
            <a href="/admin/audit-log" className="text-sm text-white/90 hover:text-white no-underline">Audit Log</a>
            <a href="/admin/signing-keys" className="text-sm text-white/90 hover:text-white no-underline">Signing Keys</a>
          </>
        )}
        <div className="ml-auto flex items-center gap-4">
          <a href="/account/profile" className="text-sm text-white/90 hover:text-white no-underline">Profile</a>
          <a href="/account/security" className="text-sm text-white/90 hover:text-white no-underline">Security</a>
          <a href="/account/sessions" className="text-sm text-white/90 hover:text-white no-underline">Sessions</a>
          <a href="/portal/logout" className="text-sm text-white/90 hover:text-white no-underline">Sign out</a>
        </div>
      </nav>
      <main className="px-8 py-6">
        {children}
      </main>
    </div>
  );
}
