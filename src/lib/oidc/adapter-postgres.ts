import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { oidcClients } from "../db/schema";
import { clientToOidcFormat } from "../db/clients";

/**
 * Postgres adapter for persistent oidc-provider models.
 * Currently handles only the "Client" model.
 * All other models are handled by the Redis adapter (DualAdapter routing).
 */
export class PostgresAdapter {
  private name: string;

  constructor(name: string) {
    this.name = name;
  }

  async upsert(
    _id: string,
    _payload: Record<string, unknown>,
    _expiresIn: number
  ): Promise<void> {
    if (this.name !== "Client") return;
    // Clients are managed via createClient() in db/clients.ts
    // oidc-provider may call upsert during client initialization — log and skip
    console.warn(
      "[PostgresAdapter] upsert called for Client — use createClient() instead"
    );
  }

  async find(id: string): Promise<Record<string, unknown> | undefined> {
    if (this.name !== "Client") return undefined;
    const db = getDb();
    const result = await db
      .select()
      .from(oidcClients)
      .where(eq(oidcClients.id, id))
      .limit(1);
    if (result.length === 0) return undefined;
    return clientToOidcFormat(result[0]) as Record<string, unknown>;
  }

  async findByUserCode(
    _userCode: string
  ): Promise<Record<string, unknown> | undefined> {
    return undefined;
  }

  async findByUid(
    _uid: string
  ): Promise<Record<string, unknown> | undefined> {
    return undefined;
  }

  async consume(_id: string): Promise<void> {}

  async destroy(id: string): Promise<void> {
    if (this.name !== "Client") return;
    const db = getDb();
    await db.delete(oidcClients).where(eq(oidcClients.id, id));
  }

  async revokeByGrantId(_grantId: string): Promise<void> {}
}

// Keep legacy export for backward compatibility (no longer needed)
export async function ensureOidcClientsTable(): Promise<void> {
  // No-op: table is managed by Drizzle migrations
}
