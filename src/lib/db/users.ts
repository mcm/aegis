import { eq, and, gt, ilike, or, desc, count } from "drizzle-orm";
import { getDb } from "./client";
import { users, userCredentials } from "./schema";

export async function createUser(data: {
  email: string;
  displayName?: string;
  givenName?: string;
  familyName?: string;
  passwordHash: string;
}) {
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({
      email: data.email.toLowerCase().trim(),
      displayName: data.displayName,
      givenName: data.givenName,
      familyName: data.familyName,
      passwordHash: data.passwordHash,
    })
    .returning();
  await db.insert(userCredentials).values({
    userId: user.id,
    passwordHash: data.passwordHash,
  });
  return user;
}

export async function getUserById(id: string) {
  const db = getDb();
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0] ?? null;
}

export async function getUserByEmail(email: string) {
  const db = getDb();
  const result = await db
    .select()
    .from(users)
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);
  return result[0] ?? null;
}

export async function updateUser(
  id: string,
  data: Partial<{
    displayName: string;
    givenName: string;
    familyName: string;
    status: "active" | "disabled" | "locked";
    mfaEnforced: boolean;
  }>
) {
  const db = getDb();
  const [updated] = await db
    .update(users)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

export async function disableUser(id: string) {
  return updateUser(id, { status: "disabled" });
}

export async function getUserCredentials(userId: string) {
  const db = getDb();
  const result = await db
    .select()
    .from(userCredentials)
    .where(eq(userCredentials.userId, userId))
    .limit(1);
  return result[0] ?? null;
}

export async function updateUserPassword(userId: string, passwordHash: string) {
  const db = getDb();
  await db
    .update(users)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await db
    .update(userCredentials)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(userCredentials.userId, userId));
}

export async function setResetToken(
  userId: string,
  tokenHash: string,
  expiresAt: Date
): Promise<void> {
  const db = getDb();
  await db
    .update(userCredentials)
    .set({ resetTokenHash: tokenHash, resetTokenExpiresAt: expiresAt })
    .where(eq(userCredentials.userId, userId));
}

export async function getUserCredentialsByResetToken(
  tokenHash: string
): Promise<{ userId: string } | null> {
  const db = getDb();
  const result = await db
    .select({ userId: userCredentials.userId })
    .from(userCredentials)
    .where(
      and(
        eq(userCredentials.resetTokenHash, tokenHash),
        gt(userCredentials.resetTokenExpiresAt, new Date())
      )
    )
    .limit(1);
  return result[0] ?? null;
}

export async function clearResetToken(userId: string): Promise<void> {
  const db = getDb();
  await db
    .update(userCredentials)
    .set({ resetTokenHash: null, resetTokenExpiresAt: null })
    .where(eq(userCredentials.userId, userId));
}

export interface ListUsersOptions {
  search?: string;
  status?: "active" | "disabled" | "locked";
  page?: number;
  pageSize?: number;
}

export async function listUsers(options: ListUsersOptions = {}): Promise<{
  users: (typeof users.$inferSelect)[];
  total: number;
}> {
  const db = getDb();
  const { search, status, page = 1, pageSize = 50 } = options;
  const conditions = [];
  if (search) {
    conditions.push(or(ilike(users.email, `%${search}%`), ilike(users.displayName, `%${search}%`)));
  }
  if (status) {
    conditions.push(eq(users.status, status));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    db.select().from(users).where(where).orderBy(desc(users.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ count: count() }).from(users).where(where),
  ]);
  return { users: rows, total: totalRows[0]?.count ?? 0 };
}
