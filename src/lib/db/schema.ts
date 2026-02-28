import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  timestamp,
  jsonb,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const userStatusEnum = pgEnum("user_status", ["active", "disabled", "locked"]);
export const mfaPolicyEnum = pgEnum("mfa_policy", ["none", "optional", "required"]);
export const keyStatusEnum = pgEnum("key_status", ["active", "retired"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  givenName: text("given_name"),
  familyName: text("family_name"),
  passwordHash: text("password_hash"),
  status: userStatusEnum("status").notNull().default("active"),
  mfaEnforced: boolean("mfa_enforced").notNull().default(false),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export const userCredentials = pgTable("user_credentials", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  passwordHash: text("password_hash").notNull(),
  resetTokenHash: text("reset_token_hash"),
  resetTokenExpiresAt: timestamp("reset_token_expires_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type UserCredential = typeof userCredentials.$inferSelect;
export type NewUserCredential = typeof userCredentials.$inferInsert;

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  description: text("description"),
  mfaPolicy: mfaPolicyEnum("mfa_policy").notNull().default("none"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Group = typeof groups.$inferSelect;
export type NewGroup = typeof groups.$inferInsert;

export const userGroups = pgTable("user_groups", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.userId, table.groupId] }),
  index("user_groups_group_id_idx").on(table.groupId),
]);

export const oidcClients = pgTable("oidc_clients", {
  id: text("id").primaryKey(),
  clientSecretHash: text("client_secret_hash"),
  clientSecretEncrypted: text("client_secret_encrypted"),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").notNull().default(sql`'[]'::jsonb`),
  scopes: jsonb("scopes").notNull().default(sql`'[]'::jsonb`),
  grantTypes: jsonb("grant_types").notNull().default(sql`'[]'::jsonb`),
  trusted: boolean("trusted").notNull().default(false),
  accessTokenLifetime: integer("access_token_lifetime"),
  refreshTokenLifetime: integer("refresh_token_lifetime"),
  idTokenLifetime: integer("id_token_lifetime"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type OidcClient = typeof oidcClients.$inferSelect;
export type NewOidcClient = typeof oidcClients.$inferInsert;

export const totpCredentials = pgTable("totp_credentials", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  encryptedSecret: text("encrypted_secret").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

export type TotpCredential = typeof totpCredentials.$inferSelect;
export type NewTotpCredential = typeof totpCredentials.$inferInsert;

export const webauthnCredentials = pgTable("webauthn_credentials", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  transports: jsonb("transports").default(sql`'[]'::jsonb`),
  deviceName: text("device_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WebAuthnCredential = typeof webauthnCredentials.$inferSelect;
export type NewWebAuthnCredential = typeof webauthnCredentials.$inferInsert;

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  eventType: text("event_type").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  outcome: text("outcome").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("audit_events_user_id_idx").on(table.userId),
  index("audit_events_event_type_idx").on(table.eventType),
  index("audit_events_created_at_idx").on(table.createdAt),
]);

export type AuditEvent = typeof auditEvents.$inferSelect;
export type NewAuditEvent = typeof auditEvents.$inferInsert;

export const signingKeys = pgTable("signing_keys", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  keyId: text("key_id").notNull().unique(),
  publicKeyPem: text("public_key_pem").notNull(),
  encryptedPrivateKey: text("encrypted_private_key").notNull(),
  algorithm: text("algorithm").notNull().default("RS256"),
  status: keyStatusEnum("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SigningKey = typeof signingKeys.$inferSelect;
export type NewSigningKey = typeof signingKeys.$inferInsert;
