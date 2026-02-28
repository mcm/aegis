"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { createUser, getUserByEmail } from "@/lib/db/users";
import { hashPassword } from "@/lib/auth/password";
import { logEvent, AuditEventType } from "@/lib/audit/log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

async function createUserAction(formData: FormData) {
  "use server";
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) redirect("/login");

  const email = (formData.get("email") as string ?? "").trim().toLowerCase();
  const displayName = (formData.get("displayName") as string ?? "").trim() || undefined;
  const givenName = (formData.get("givenName") as string ?? "").trim() || undefined;
  const familyName = (formData.get("familyName") as string ?? "").trim() || undefined;
  const password = formData.get("password") as string ?? "";

  if (!email || !password) {
    redirect("/admin/users/create?error=Email+and+password+are+required");
  }
  if (password.length < 12) {
    redirect("/admin/users/create?error=Password+must+be+at+least+12+characters");
  }
  if (password.length > 128) {
    redirect("/admin/users/create?error=Password+must+be+128+characters+or+fewer");
  }

  const existing = await getUserByEmail(email);
  if (existing) {
    redirect("/admin/users/create?error=A+user+with+that+email+already+exists");
  }

  const passwordHash = await hashPassword(password);
  const user = await createUser({ email, displayName, givenName, familyName, passwordHash });

  await logEvent({
    userId: session.userId,
    eventType: AuditEventType.USER_CREATED,
    outcome: "success",
    metadata: { createdUserId: user.id, email },
  });

  revalidatePath("/admin/users");
  redirect("/admin/users");
}

interface SearchParams {
  error?: string;
}

export default async function AdminCreateUserPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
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
        <a href="/admin/users">← Back to Users</a>
      </Button>
      <h1 className="text-2xl font-semibold mb-6">Create User</h1>

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{decodeURIComponent(error)}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-6">
          <form action={createUserAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email *</Label>
              <Input id="email" name="email" type="email" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="displayName">Display Name</Label>
              <Input id="displayName" name="displayName" type="text" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="givenName">Given Name</Label>
              <Input id="givenName" name="givenName" type="text" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="familyName">Family Name</Label>
              <Input id="familyName" name="familyName" type="text" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password *</Label>
              <Input id="password" name="password" type="password" required minLength={12} maxLength={128} />
            </div>
            <Button type="submit">Create User</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
