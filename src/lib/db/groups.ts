import { and, eq } from "drizzle-orm";
import { getDb } from "./client";
import { groups, userGroups, users } from "./schema";

export async function createGroup(data: {
  name: string;
  description?: string;
  mfaPolicy?: "none" | "optional" | "required";
}) {
  const db = getDb();
  const [group] = await db
    .insert(groups)
    .values({
      name: data.name,
      description: data.description,
      mfaPolicy: data.mfaPolicy ?? "none",
    })
    .returning();
  return group;
}

export async function getGroupById(id: string) {
  const db = getDb();
  const result = await db.select().from(groups).where(eq(groups.id, id)).limit(1);
  return result[0] ?? null;
}

export async function getGroupByName(name: string) {
  const db = getDb();
  const result = await db.select().from(groups).where(eq(groups.name, name)).limit(1);
  return result[0] ?? null;
}

export async function listGroups() {
  const db = getDb();
  return db.select().from(groups);
}

export async function addUserToGroup(userId: string, groupId: string) {
  const db = getDb();
  await db.insert(userGroups).values({ userId, groupId }).onConflictDoNothing();
}

export async function removeUserFromGroup(userId: string, groupId: string) {
  const db = getDb();
  await db
    .delete(userGroups)
    .where(and(eq(userGroups.userId, userId), eq(userGroups.groupId, groupId)));
}

export async function getUserGroups(userId: string) {
  const db = getDb();
  const result = await db
    .select({ group: groups })
    .from(userGroups)
    .innerJoin(groups, eq(userGroups.groupId, groups.id))
    .where(eq(userGroups.userId, userId));
  return result.map((r) => r.group);
}

export async function getGroupMembers(groupId: string) {
  const db = getDb();
  const result = await db
    .select({ user: users })
    .from(userGroups)
    .innerJoin(users, eq(userGroups.userId, users.id))
    .where(eq(userGroups.groupId, groupId));
  return result.map((r) => r.user);
}

export async function updateGroup(
  id: string,
  data: Partial<{ name: string; description: string; mfaPolicy: "none" | "optional" | "required" }>
): Promise<typeof groups.$inferSelect | null> {
  const db = getDb();
  const result = await db.update(groups).set(data).where(eq(groups.id, id)).returning();
  return result[0] ?? null;
}
