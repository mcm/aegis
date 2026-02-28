import { eq } from "drizzle-orm";
import { randomBytes } from "crypto";
import { getDb } from "./client";
import { oidcClients } from "./schema";
import { encrypt, decrypt } from "../security/encryption";

export async function createClient(data: {
  name: string;
  redirectUris: string[];
  scopes?: string[];
  grantTypes?: string[];
  trusted?: boolean;
  accessTokenLifetime?: number;
  refreshTokenLifetime?: number;
  idTokenLifetime?: number;
}): Promise<{
  client: typeof oidcClients.$inferSelect;
  plainSecret: string;
}> {
  const db = getDb();
  const clientId = `client_${randomBytes(8).toString("hex")}`;
  const plainSecret = randomBytes(32).toString("hex");
  const clientSecretEncrypted = encrypt(plainSecret);

  const [client] = await db
    .insert(oidcClients)
    .values({
      id: clientId,
      clientSecretEncrypted,
      name: data.name,
      redirectUris: data.redirectUris,
      scopes: data.scopes ?? ["openid", "profile", "email"],
      grantTypes: data.grantTypes ?? ["authorization_code"],
      trusted: data.trusted ?? false,
      accessTokenLifetime: data.accessTokenLifetime,
      refreshTokenLifetime: data.refreshTokenLifetime,
      idTokenLifetime: data.idTokenLifetime,
    })
    .returning();

  return { client, plainSecret };
}

export async function getClientById(id: string) {
  const db = getDb();
  const result = await db
    .select()
    .from(oidcClients)
    .where(eq(oidcClients.id, id))
    .limit(1);
  return result[0] ?? null;
}

export async function listClients() {
  const db = getDb();
  return db.select().from(oidcClients);
}

export async function deleteClient(id: string) {
  const db = getDb();
  await db.delete(oidcClients).where(eq(oidcClients.id, id));
}

export async function updateClient(
  id: string,
  data: Partial<{
    name: string;
    redirectUris: string[];
    scopes: string[];
    grantTypes: string[];
    trusted: boolean;
    accessTokenLifetime: number | null;
    refreshTokenLifetime: number | null;
    idTokenLifetime: number | null;
  }>
): Promise<typeof oidcClients.$inferSelect | null> {
  const db = getDb();
  const result = await db.update(oidcClients).set(data).where(eq(oidcClients.id, id)).returning();
  return result[0] ?? null;
}

/**
 * Convert a DB client record to the oidc-provider Client object format.
 * This decrypts the client secret for use by oidc-provider.
 */
export function clientToOidcFormat(
  client: typeof oidcClients.$inferSelect
): Record<string, unknown> {
  const result: Record<string, unknown> = {
    client_id: client.id,
    client_name: client.name,
    redirect_uris: client.redirectUris as string[],
    grant_types: (client.grantTypes as string[]) ?? ["authorization_code"],
    response_types: ["code"],
    scope: ((client.scopes as string[]) ?? ["openid"]).join(" "),
    token_endpoint_auth_method: "client_secret_basic",
  };

  if (client.clientSecretEncrypted) {
    result.client_secret = decrypt(client.clientSecretEncrypted);
  }

  if (client.accessTokenLifetime) {
    result["access_token_ttl"] = client.accessTokenLifetime;
  }

  return result;
}
