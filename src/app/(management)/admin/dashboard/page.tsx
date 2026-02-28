import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getDashboardMetrics } from "@/lib/db/dashboard";
import { Card, CardContent } from "@/components/ui/card";

export default async function AdminDashboardPage() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const metrics = await getDashboardMetrics();

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-6">Dashboard</h1>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {[
          { label: "Active Users", value: metrics.totalActiveUsers },
          { label: "Total Users", value: metrics.totalUsers },
          { label: "Logins (24h)", value: metrics.loginVolume24h },
          { label: "Logins (7d)", value: metrics.loginVolume7d },
          { label: "Logins (30d)", value: metrics.loginVolume30d },
          { label: "Failed Attempts (24h)", value: metrics.failedAttempts24h },
          { label: "MFA Enrolled Users", value: metrics.mfaAdoptionCount },
          { label: "Disabled Users", value: metrics.totalDisabledUsers },
        ].map(({ label, value }) => (
          <Card key={label} className="text-center">
            <CardContent className="pt-6">
              <div className="text-4xl font-bold">{value}</div>
              <div className="text-sm text-muted-foreground mt-1">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
