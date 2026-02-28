import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { createGroup, getGroupByName } from "@/lib/db/groups";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";

async function createGroupAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const name = (formData.get("name") as string ?? "").trim();
  const description = (formData.get("description") as string ?? "").trim() || undefined;
  const mfaPolicy = (formData.get("mfaPolicy") as "none" | "optional" | "required") ?? "none";

  if (!name) {
    redirect("/admin/groups/create?error=Name+is+required");
  }

  const existing = await getGroupByName(name);
  if (existing) {
    redirect("/admin/groups/create?error=A+group+with+that+name+already+exists");
  }

  const group = await createGroup({ name, description, mfaPolicy });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.GROUP_CREATED,
    outcome: "success",
    metadata: { groupId: group.id, name },
  });

  revalidatePath("/admin/groups");
  redirect("/admin/groups");
}

interface SearchParams {
  error?: string;
}

export default async function AdminCreateGroupPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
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
        <a href="/admin/groups">← Back to Groups</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-6">Create Group</h1>

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{decodeURIComponent(error)}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-6">
          <form action={createGroupAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Name *</Label>
              <Input id="name" name="name" type="text" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" rows={3} className="resize-y" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mfaPolicy">MFA Policy</Label>
              <select
                id="mfaPolicy"
                name="mfaPolicy"
                defaultValue="none"
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
              >
                <option value="none">None</option>
                <option value="optional">Optional</option>
                <option value="required">Required</option>
              </select>
            </div>
            <Button type="submit">Create Group</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
