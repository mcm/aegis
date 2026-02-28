import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { listSigningKeys } from "@/lib/db/signing-keys";
import { SigningKeysClient } from "./SigningKeysClient";

export default async function AdminSigningKeysPage() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/portal/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const keys = await listSigningKeys();
  const safeKeys = keys.map((k) => ({
    id: k.id,
    keyId: k.keyId,
    algorithm: k.algorithm,
    status: k.status,
    createdAt: k.createdAt.toISOString(),
  }));

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-2">Signing Keys</h1>
      <p className="text-muted-foreground text-sm mb-6">
        Manage JWT signing keys. Retiring a key will not invalidate existing tokens signed with it, but no new tokens will be signed with it. At least one active key must remain.
      </p>
      <SigningKeysClient initialKeys={safeKeys} />
    </div>
  );
}
