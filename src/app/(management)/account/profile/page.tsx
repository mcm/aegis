import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { getUserById, updateUser } from "@/lib/db/users";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

async function updateProfileAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session) redirect("/login");

  const displayName = (formData.get("displayName") as string ?? "").trim() || undefined;
  const givenName = (formData.get("givenName") as string ?? "").trim() || undefined;
  const familyName = (formData.get("familyName") as string ?? "").trim() || undefined;

  await updateUser(session.userId, { displayName, givenName, familyName });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.USER_UPDATED,
    outcome: "success",
    metadata: { selfUpdate: true },
  });

  revalidatePath("/account/profile");
  redirect("/account/profile?success=Profile+updated");
}

interface SearchParams {
  success?: string;
  error?: string;
}

export default async function AccountProfilePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session) redirect("/login");

  const user = await getUserById(session.userId);
  if (!user) redirect("/login");

  const sp = await searchParams;

  return (
    <div className="max-w-lg">
      <h1 className="text-2xl font-semibold mb-6">Profile</h1>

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

      <Card className="mb-6">
        <CardContent className="pt-4">
          <p className="text-sm font-medium">Email</p>
          <p className="text-muted-foreground">{user.email}</p>
          <p className="text-xs text-muted-foreground mt-1">Email cannot be changed.</p>
        </CardContent>
      </Card>

      <form action={updateProfileAction} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="displayName">Display Name</Label>
          <Input
            id="displayName"
            name="displayName"
            type="text"
            defaultValue={user.displayName ?? ""}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="givenName">Given Name</Label>
          <Input
            id="givenName"
            name="givenName"
            type="text"
            defaultValue={user.givenName ?? ""}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="familyName">Family Name</Label>
          <Input
            id="familyName"
            name="familyName"
            type="text"
            defaultValue={user.familyName ?? ""}
          />
        </div>
        <Button type="submit">Save Profile</Button>
      </form>
    </div>
  );
}
