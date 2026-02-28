import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { getClientById, updateClient, deleteClient } from "@/lib/db/clients";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { FlashSecret } from "./FlashSecret";
import { DeleteApplicationButton } from "./DeleteApplicationButton";

async function updateClientAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const id = formData.get("id") as string;
  const name = (formData.get("name") as string ?? "").trim();
  const redirectUrisRaw = (formData.get("redirectUris") as string ?? "").trim();
  const scopesRaw = (formData.get("scopes") as string ?? "").trim();
  const grantTypesRaw = (formData.get("grantTypes") as string ?? "").trim();
  const trusted = formData.get("trusted") === "on";

  if (!name) redirect(`/admin/applications/${id}?error=Name+is+required`);

  const redirectUris = redirectUrisRaw.split("\n").map((u) => u.trim()).filter(Boolean);
  const scopes = scopesRaw.split(/[\s,]+/).filter(Boolean);
  const grantTypes = grantTypesRaw.split(/[\s,]+/).filter(Boolean);

  await updateClient(id, { name, redirectUris, scopes, grantTypes, trusted });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.CLIENT_UPDATED,
    outcome: "success",
    metadata: { clientId: id },
  });

  revalidatePath(`/admin/applications/${id}`);
  redirect(`/admin/applications/${id}?success=Application+updated`);
}

async function deleteClientAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const id = formData.get("id") as string;
  await deleteClient(id);

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.CLIENT_DELETED,
    outcome: "success",
    metadata: { clientId: id },
  });

  revalidatePath("/admin/applications");
  redirect("/admin/applications");
}

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string; show_secret?: string }>;
}

export default async function AdminEditApplicationPage({ params, searchParams }: PageProps) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const { id } = await params;
  const sp = await searchParams;

  const client = await getClientById(id);
  if (!client) {
    return <div className="p-6">Application not found.</div>;
  }

  const redirectUris = (client.redirectUris as string[]).join("\n");
  const scopes = (client.scopes as string[]).join(" ");
  const grantTypes = (client.grantTypes as string[]).join(" ");

  return (
    <div className="max-w-lg">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <a href="/admin/applications">← Back to Applications</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-1">Edit Application</h1>
      <p className="font-mono text-sm text-muted-foreground mb-6">{client.id}</p>

      {sp.show_secret === "1" && (
        <FlashSecret clientId={id} />
      )}

      {sp.success && (
        <Alert variant="success" className="mb-4">
          <AlertDescription>{decodeURIComponent(sp.success)}</AlertDescription>
        </Alert>
      )}
      {sp.error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{decodeURIComponent(sp.error)}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold">Configuration</h2>
          </CardHeader>
          <CardContent>
            <form action={updateClientAction} className="space-y-4">
              <input type="hidden" name="id" value={client.id} />
              <div className="space-y-1.5">
                <Label htmlFor="name">Application Name *</Label>
                <Input id="name" name="name" type="text" required defaultValue={client.name} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="redirectUris">Redirect URIs (one per line)</Label>
                <Textarea
                  id="redirectUris"
                  name="redirectUris"
                  rows={4}
                  defaultValue={redirectUris}
                  className="resize-y font-mono text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="scopes">Scopes</Label>
                <Input id="scopes" name="scopes" type="text" defaultValue={scopes} className="font-mono" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="grantTypes">Grant Types</Label>
                <Input id="grantTypes" name="grantTypes" type="text" defaultValue={grantTypes} className="font-mono" />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="trusted" name="trusted" defaultChecked={client.trusted} />
                <Label htmlFor="trusted">Trusted (skip consent screen)</Label>
              </div>
              <Button type="submit">Save Changes</Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-destructive">
          <CardHeader>
            <h2 className="text-lg font-semibold text-destructive">Danger Zone</h2>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm mb-4">Deleting this application cannot be undone. All tokens for this client will be invalidated.</p>
            <DeleteApplicationButton clientId={client.id} deleteAction={deleteClientAction} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
