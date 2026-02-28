import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { getUserById, updateUser } from "@/lib/db/users";
import { getUserGroups, listGroups, addUserToGroup, removeUserFromGroup } from "@/lib/db/groups";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmRemoveFromGroup } from "./confirm-remove-group";
import { ForcePasswordResetButton } from "./ForcePasswordResetButton";
import { UserSessionsSection } from "./UserSessionsSection";

async function updateUserAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const id = formData.get("id") as string;
  const displayName = (formData.get("displayName") as string ?? "").trim() || undefined;
  const givenName = (formData.get("givenName") as string ?? "").trim() || undefined;
  const familyName = (formData.get("familyName") as string ?? "").trim() || undefined;
  const status = formData.get("status") as "active" | "disabled" | "locked";
  const mfaEnforced = formData.get("mfaEnforced") === "on";

  await updateUser(id, { displayName, givenName, familyName, status, mfaEnforced });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.USER_UPDATED,
    outcome: "success",
    metadata: { targetUserId: id },
  });

  revalidatePath(`/admin/users/${id}`);
  redirect(`/admin/users/${id}?success=User+updated`);
}

async function addToGroupAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const userId = formData.get("userId") as string;
  const groupId = formData.get("groupId") as string;
  if (userId && groupId) {
    await addUserToGroup(userId, groupId);
  }

  revalidatePath(`/admin/users/${userId}`);
  redirect(`/admin/users/${userId}?success=Group+added`);
}

async function removeFromGroupAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const userId = formData.get("userId") as string;
  const groupId = formData.get("groupId") as string;
  if (userId && groupId) {
    await removeUserFromGroup(userId, groupId);
  }

  revalidatePath(`/admin/users/${userId}`);
  redirect(`/admin/users/${userId}?success=Group+removed`);
}

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function AdminEditUserPage({ params, searchParams }: PageProps) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const { id } = await params;
  const sp = await searchParams;

  const user = await getUserById(id);
  if (!user) {
    return <div className="p-6">User not found.</div>;
  }

  const [userGroups, allGroups] = await Promise.all([
    getUserGroups(id),
    listGroups(),
  ]);

  const userGroupIds = new Set(userGroups.map((g) => g.id));
  const availableGroups = allGroups.filter((g) => !userGroupIds.has(g.id));

  return (
    <div className="max-w-xl">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <a href="/admin/users">← Back to Users</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-1">Edit User</h1>
      <p className="text-muted-foreground text-sm mb-6">{user.email}</p>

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
            <h2 className="text-lg font-semibold">Profile</h2>
          </CardHeader>
          <CardContent>
            <form action={updateUserAction} className="space-y-4">
              <input type="hidden" name="id" value={user.id} />
              <div className="space-y-1.5">
                <Label htmlFor="displayName">Display Name</Label>
                <Input id="displayName" name="displayName" type="text" defaultValue={user.displayName ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="givenName">Given Name</Label>
                <Input id="givenName" name="givenName" type="text" defaultValue={user.givenName ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="familyName">Family Name</Label>
                <Input id="familyName" name="familyName" type="text" defaultValue={user.familyName ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="status">Status</Label>
                <select
                  id="status"
                  name="status"
                  defaultValue={user.status}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                >
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                  <option value="locked">Locked</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="mfaEnforced" name="mfaEnforced" defaultChecked={user.mfaEnforced ?? false} />
                <Label htmlFor="mfaEnforced">Require MFA</Label>
              </div>
              <Button type="submit">Save Changes</Button>
            </form>
            <ForcePasswordResetButton userId={user.id} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold">Group Membership</h2>
          </CardHeader>
          <CardContent>
            {userGroups.length === 0 ? (
              <p className="text-muted-foreground text-sm mb-4">Not a member of any groups.</p>
            ) : (
              <div className="flex flex-wrap gap-2 mb-4">
                {userGroups.map((group) => (
                  <ConfirmRemoveFromGroup
                    key={group.id}
                    userId={user.id}
                    groupId={group.id}
                    groupName={group.name}
                    action={removeFromGroupAction}
                  />
                ))}
              </div>
            )}

            {availableGroups.length > 0 && (
              <form action={addToGroupAction} className="flex gap-2">
                <input type="hidden" name="userId" value={user.id} />
                <select
                  name="groupId"
                  className="flex-1 px-3 py-2 border border-input rounded-md bg-background text-sm"
                >
                  {availableGroups.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
                <Button type="submit">Add to Group</Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <UserSessionsSection userId={user.id} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
