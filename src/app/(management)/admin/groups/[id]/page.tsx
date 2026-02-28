import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { getGroupById, updateGroup, getGroupMembers, removeUserFromGroup } from "@/lib/db/groups";
import { listUsers } from "@/lib/db/users";
import { addUserToGroup } from "@/lib/db/groups";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmRemoveMember } from "./confirm-remove-member";

async function updateGroupAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const id = formData.get("id") as string;
  const name = (formData.get("name") as string ?? "").trim();
  const description = (formData.get("description") as string ?? "").trim() || undefined;
  const mfaPolicy = (formData.get("mfaPolicy") as "none" | "optional" | "required") ?? "none";

  if (!name) redirect(`/admin/groups/${id}?error=Name+is+required`);

  await updateGroup(id, { name, description, mfaPolicy });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.GROUP_UPDATED,
    outcome: "success",
    metadata: { groupId: id },
  });

  revalidatePath(`/admin/groups/${id}`);
  redirect(`/admin/groups/${id}?success=Group+updated`);
}

async function addMemberAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const groupId = formData.get("groupId") as string;
  const userId = formData.get("userId") as string;
  if (groupId && userId) {
    await addUserToGroup(userId, groupId);
  }

  revalidatePath(`/admin/groups/${groupId}`);
  redirect(`/admin/groups/${groupId}?success=Member+added`);
}

async function removeMemberAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const groupId = formData.get("groupId") as string;
  const userId = formData.get("userId") as string;
  if (groupId && userId) {
    await removeUserFromGroup(userId, groupId);
  }

  revalidatePath(`/admin/groups/${groupId}`);
  redirect(`/admin/groups/${groupId}?success=Member+removed`);
}

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function AdminEditGroupPage({ params, searchParams }: PageProps) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const { id } = await params;
  const sp = await searchParams;

  const group = await getGroupById(id);
  if (!group) {
    return <div className="p-6">Group not found.</div>;
  }

  const [members, allUsersResult] = await Promise.all([
    getGroupMembers(id),
    listUsers({ pageSize: 200 }),
  ]);

  const memberIds = new Set(members.map((m) => m.id));
  const nonMembers = allUsersResult.users.filter((u) => !memberIds.has(u.id));

  return (
    <div className="max-w-xl">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <a href="/admin/groups">← Back to Groups</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-1">Edit Group</h1>
      <p className="text-muted-foreground text-sm mb-6">{group.name}</p>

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
            <h2 className="text-lg font-semibold">Details</h2>
          </CardHeader>
          <CardContent>
            <form action={updateGroupAction} className="space-y-4">
              <input type="hidden" name="id" value={group.id} />
              <div className="space-y-1.5">
                <Label htmlFor="name">Name *</Label>
                <Input id="name" name="name" type="text" required defaultValue={group.name} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" name="description" rows={3} defaultValue={group.description ?? ""} className="resize-y" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mfaPolicy">MFA Policy</Label>
                <select
                  id="mfaPolicy"
                  name="mfaPolicy"
                  defaultValue={group.mfaPolicy}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                >
                  <option value="none">None</option>
                  <option value="optional">Optional</option>
                  <option value="required">Required</option>
                </select>
              </div>
              <Button type="submit">Save Changes</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold">Members ({members.length})</h2>
          </CardHeader>
          <CardContent>
            {members.length === 0 ? (
              <p className="text-muted-foreground text-sm mb-4">No members.</p>
            ) : (
              <div className="rounded-md border mb-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Email</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell>{member.email}</TableCell>
                        <TableCell className="text-muted-foreground">{member.displayName ?? "—"}</TableCell>
                        <TableCell>
                          <ConfirmRemoveMember
                            groupId={group.id}
                            userId={member.id}
                            memberEmail={member.email}
                            action={removeMemberAction}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {nonMembers.length > 0 && (
              <form action={addMemberAction} className="flex gap-2">
                <input type="hidden" name="groupId" value={group.id} />
                <select
                  name="userId"
                  className="flex-1 px-3 py-2 border border-input rounded-md bg-background text-sm"
                >
                  {nonMembers.map((u) => (
                    <option key={u.id} value={u.id}>{u.email}</option>
                  ))}
                </select>
                <Button type="submit">Add Member</Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
