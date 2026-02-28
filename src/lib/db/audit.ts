import { getDb } from "./client";
import { auditEvents } from "./schema";
import { users } from "./schema";
import { desc, eq, and, gte, lte, ilike, or, count } from "drizzle-orm";

export interface AuditEventFilter {
  eventType?: string;
  userId?: string;
  outcome?: "success" | "failure";
  from?: Date;
  to?: Date;
  search?: string;
}

export type AuditEventRow = {
  id: string;
  userId: string | null;
  userEmail: string | null;
  eventType: string;
  ipAddress: string | null;
  userAgent: string | null;
  outcome: string;
  metadata: unknown;
  createdAt: Date;
};

export async function getAuditEvents(
  page: number,
  pageSize: number,
  filters: AuditEventFilter = {}
): Promise<{ events: AuditEventRow[]; total: number }> {
  const db = getDb();
  const conditions = [];

  if (filters.eventType) conditions.push(eq(auditEvents.eventType, filters.eventType));
  if (filters.userId) conditions.push(eq(auditEvents.userId, filters.userId));
  if (filters.outcome) conditions.push(eq(auditEvents.outcome, filters.outcome));
  if (filters.from) conditions.push(gte(auditEvents.createdAt, filters.from));
  if (filters.to) conditions.push(lte(auditEvents.createdAt, filters.to));
  if (filters.search) {
    conditions.push(or(
      ilike(auditEvents.eventType, `%${filters.search}%`),
      ilike(auditEvents.ipAddress, `%${filters.search}%`)
    ));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [events, totalRows] = await Promise.all([
    db
      .select({
        id: auditEvents.id,
        userId: auditEvents.userId,
        userEmail: users.email,
        eventType: auditEvents.eventType,
        ipAddress: auditEvents.ipAddress,
        userAgent: auditEvents.userAgent,
        outcome: auditEvents.outcome,
        metadata: auditEvents.metadata,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.userId, users.id))
      .where(where)
      .orderBy(desc(auditEvents.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ count: count() }).from(auditEvents).where(where),
  ]);

  return { events: events as AuditEventRow[], total: totalRows[0]?.count ?? 0 };
}
