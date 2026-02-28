import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/db/clients";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import Redis from "ioredis";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";

let redisClient: Redis | null = null;
function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

async function createClientAction(formData: FormData): Promise<never> {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const name = (formData.get("name") as string ?? "").trim();
  const redirectUrisRaw = (formData.get("redirectUris") as string ?? "").trim();
  const scopesRaw = (formData.get("scopes") as string ?? "openid profile email").trim();
  const grantTypesRaw = (formData.get("grantTypes") as string ?? "authorization_code").trim();
  const trusted = formData.get("trusted") === "on";

  if (!name) redirect("/admin/applications/create?error=Name+is+required");

  const redirectUris = redirectUrisRaw.split("\n").map((u) => u.trim()).filter(Boolean);
  const scopes = scopesRaw.split(/[\s,]+/).filter(Boolean);
  const grantTypes = grantTypesRaw.split(/[\s,]+/).filter(Boolean);

  const { client, plainSecret } = await createClient({ name, redirectUris, scopes, grantTypes, trusted });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.CLIENT_CREATED,
    outcome: "success",
    metadata: { clientId: client.id, name },
  });

  // Store the plaintext secret in Redis for 30 seconds (one-time flash read)
  await getRedis().setex(`flash:secret:${client.id}`, 30, plainSecret);

  revalidatePath("/admin/applications");
  redirect(`/admin/applications/${client.id}?show_secret=1`);
}

interface SearchParams {
  error?: string;
}

export default async function AdminCreateApplicationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const params = await searchParams;
  const error = params.error;

  return (
    <div className="max-w-lg">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <a href="/admin/applications">← Back to Applications</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-6">Register Application</h1>

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{decodeURIComponent(error)}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-6">
          <form action={createClientAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Application Name *</Label>
              <Input id="name" name="name" type="text" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="redirectUris">Redirect URIs (one per line)</Label>
              <Textarea
                id="redirectUris"
                name="redirectUris"
                rows={4}
                placeholder="https://yourapp.example.com/callback"
                className="resize-y font-mono text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="scopes">Scopes (space-separated)</Label>
              <Input id="scopes" name="scopes" type="text" defaultValue="openid profile email" className="font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grantTypes">Grant Types (space-separated)</Label>
              <Input id="grantTypes" name="grantTypes" type="text" defaultValue="authorization_code" className="font-mono" />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="trusted" name="trusted" />
              <Label htmlFor="trusted">Trusted (skip consent screen)</Label>
            </div>
            <Button type="submit">Register Application</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
