import { readFileSync } from "fs";
import { resolve } from "path";

// Load .env.local manually before any DB imports
try {
  const content = readFileSync(resolve(process.cwd(), ".env.local"), "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key && !(key in process.env)) process.env[key] = value;
  }
} catch {
  /* ignore — env vars may already be set */
}

// Dynamic imports so env is loaded before DB connections are established
async function seed() {
  const { hashPassword } = await import("../src/lib/auth/password");
  const { createUser, getUserByEmail } = await import("../src/lib/db/users");
  const { createGroup, getGroupByName, addUserToGroup } = await import("../src/lib/db/groups");
  const { logEvent, AuditEventType } = await import("../src/lib/audit/log");
  const { createClient, listClients } = await import("../src/lib/db/clients");

  console.log("[seed] Starting...");

  let adminGroup = await getGroupByName("admin");
  if (!adminGroup) {
    adminGroup = await createGroup({
      name: "admin",
      description: "System administrators",
      mfaPolicy: "required",
    });
    console.log("[seed] Created admin group:", adminGroup.id);
  } else {
    console.log("[seed] Admin group already exists:", adminGroup.id);
  }

  const adminEmail = "admin@example.com";
  let adminUser = await getUserByEmail(adminEmail);
  if (!adminUser) {
    const passwordHash = await hashPassword("Admin@123456!");
    adminUser = await createUser({
      email: adminEmail,
      displayName: "System Admin",
      givenName: "System",
      familyName: "Admin",
      passwordHash,
    });
    console.log("[seed] Created admin user:", adminUser.id);
    await addUserToGroup(adminUser.id, adminGroup.id);
    await logEvent({
      userId: adminUser.id,
      eventType: AuditEventType.USER_CREATED,
      outcome: "success",
      metadata: { source: "seed" },
    });
  } else {
    console.log("[seed] Admin user already exists:", adminUser.id);
  }

  // Add test OIDC client
  const existingClients = await listClients();
  if (existingClients.length === 0) {
    const { client, plainSecret } = await createClient({
      name: "Test Client",
      redirectUris: ["http://localhost:3001/callback"],
      scopes: ["openid", "profile", "email", "groups"],
      grantTypes: ["authorization_code", "refresh_token"],
      trusted: true,
    });
    console.log("[seed] Created test client:", client.id);
    console.log("[seed] Test client secret:", plainSecret);
  } else {
    console.log("[seed] OIDC clients already exist:", existingClients.length);
  }

  console.log("[seed] Done.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("[seed] Error:", err);
  process.exit(1);
});
