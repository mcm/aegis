import { Provider } from "oidc-provider";
import { DualAdapter } from "./adapter";
import { loadSigningKeys } from "../security/keys";
import { getUserByEmail, getUserById } from "../db/users";
import { getUserGroups } from "../db/groups";
import { verifyPassword } from "../auth/password";
import { getClientById } from "../db/clients";

let providerInstance: Provider | null = null;

/**
 * Return the singleton oidc-provider instance, initializing it on first call.
 *
 * Configuration highlights:
 * - PKCE required for all clients
 * - Scopes: openid, profile, email, groups, offline_access
 * - DualAdapter: Client model in Postgres, all others in Redis
 * - Trusted clients skip the consent screen (loadExistingGrant auto-approves)
 * - Signing keys loaded from DB (persisted across restarts)
 */
export async function getProvider(): Promise<Provider> {
  if (providerInstance) return providerInstance;

  const jwks = await loadSigningKeys();
  const issuer = process.env.OIDC_ISSUER || "http://localhost:3000";

  const provider = new Provider(issuer, {
    adapter: DualAdapter,

    jwks,

    pkce: {
      required: () => true,
    },

    cookies: {
      keys: [
        process.env.OIDC_COOKIE_SECRET ||
          "dev-cookie-secret-32-chars-needed!!",
      ],
      short: { path: "/" },
      long: { path: "/" },
    },

    scopes: ["openid", "profile", "email", "groups", "offline_access"],

    claims: {
      openid: ["sub"],
      profile: ["name", "given_name", "family_name"],
      email: ["email"],
      groups: ["groups"],
    },

    conformIdTokenClaims: false,

    features: {
      devInteractions: { enabled: false },
      revocation: { enabled: true },
      introspection: { enabled: true },
      resourceIndicators: { enabled: false },
    },

    ttl: {
      AuthorizationCode: 60,
      AccessToken: 3600,
      IdToken: 3600,
      RefreshToken: 30 * 24 * 3600, // 30 days
      Grant: 30 * 24 * 3600,
      Session: 24 * 3600,
      Interaction: 3600,
    },

    interactions: {
      url(_ctx: any, interaction: any) {
        return `/interaction/${interaction.uid}`;
      },
    },

    issueRefreshToken: async (_ctx: any, client: any, code: any) => {
      return (
        client.grantTypeAllowed("refresh_token") &&
        (code.scopes.has("offline_access") ||
          client.grantTypes?.includes("refresh_token"))
      );
    },

    loadExistingGrant: async (ctx: any) => {
      const { client, session, params } = ctx.oidc;
      if (!session?.accountId) return undefined;

      // Check if client is trusted (skip consent)
      const dbClient = await getClientById(client.clientId);
      if (dbClient?.trusted) {
        const grant = new ctx.oidc.provider.Grant({
          accountId: session.accountId,
          clientId: client.clientId,
        });
        grant.addOIDCScope(params.scope || "openid");
        grant.addOIDCClaims(["sub"]);
        await grant.save();
        return grant;
      }

      // Check result.consent.grantId first (set after interactionFinished for consent)
      const grantId = ctx.oidc.result?.consent?.grantId
        || session.grantIdFor(client.clientId);
      if (grantId) {
        return ctx.oidc.provider.Grant.find(grantId);
      }
      return undefined;
    },

    rotateRefreshToken: true,

    findAccount: async (_ctx: any, id: any) => {
      const user = await getUserById(id);
      if (!user || user.status !== "active") return undefined;

      return {
        accountId: id,
        async claims(_use: string, scope: string) {
          const userGroups = await getUserGroups(id);
          const groupNames = userGroups.map((g) => g.name);

          const base: Record<string, unknown> = { sub: id };

          if (scope.includes("profile")) {
            base.name =
              user.displayName ||
              `${user.givenName || ""} ${user.familyName || ""}`.trim() ||
              user.email;
            base.given_name = user.givenName;
            base.family_name = user.familyName;
          }

          if (scope.includes("email")) {
            base.email = user.email;
          }

          if (scope.includes("groups")) {
            base.groups = groupNames;
          }

          return base;
        },
      };
    },
  });

  providerInstance = provider;
  return provider;
}

/**
 * Find and verify a user account for the login interaction.
 */
export async function verifyUserCredentials(
  email: string,
  password: string
): Promise<{ accountId: string } | null> {
  const user = await getUserByEmail(email);
  if (!user || user.status !== "active") return null;
  if (!user.passwordHash) return null;

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;

  return { accountId: user.id };
}
