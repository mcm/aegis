import { desc, eq } from "drizzle-orm";
import { getDb } from "./client";
import { signingKeys } from "./schema";

export type SigningKeyRow = typeof signingKeys.$inferSelect;

export async function listSigningKeys(): Promise<SigningKeyRow[]> {
  const db = getDb();
  return db
    .select()
    .from(signingKeys)
    .orderBy(desc(signingKeys.createdAt));
}

export async function retireSigningKey(id: string): Promise<SigningKeyRow | null> {
  const db = getDb();
  const result = await db
    .update(signingKeys)
    .set({ status: "retired" })
    .where(eq(signingKeys.id, id))
    .returning();
  return result[0] ?? null;
}
