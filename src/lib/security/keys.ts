import { generateKeyPair } from "crypto";
import { promisify } from "util";
import { importPKCS8, exportJWK } from "jose";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { signingKeys } from "../db/schema";
import { encrypt, decrypt } from "./encryption";

const generateKeyPairAsync = promisify(generateKeyPair);

export interface JwkWithKid {
  kty: string;
  kid: string;
  alg: string;
  use: string;
  [key: string]: unknown;
}

/**
 * Load active RSA signing keys from the database, generating and storing a new key if none exist.
 * The private key is stored encrypted (AES-256-GCM) using SIGNING_KEY_ENCRYPTION_SECRET.
 * Returns a JWKS object suitable for passing to oidc-provider's `jwks` configuration option.
 */
export async function loadSigningKeys(): Promise<{ keys: JwkWithKid[] }> {
  const db = getDb();
  const rows = await db
    .select()
    .from(signingKeys)
    .where(eq(signingKeys.status, "active"));

  if (rows.length === 0) {
    const keyRecord = await generateAndStoreKey();
    const jwk = await rowToJwk(keyRecord);
    return { keys: [jwk] };
  }

  const jwks = await Promise.all(rows.map(rowToJwk));
  return { keys: jwks };
}

async function generateAndStoreKey() {
  // generateKeyPairAsync with rsa requires specific typing
  const { privateKey, publicKey } = await (generateKeyPairAsync as (
    type: "rsa",
    options: object
  ) => Promise<{ privateKey: string; publicKey: string }>)("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const kid = `sig-${Date.now()}`;
  const encryptedPrivateKey = encrypt(privateKey as unknown as string);

  const db = getDb();
  const [row] = await db
    .insert(signingKeys)
    .values({
      keyId: kid,
      publicKeyPem: publicKey as unknown as string,
      encryptedPrivateKey,
      algorithm: "RS256",
      status: "active",
    })
    .returning();

  return row;
}

async function rowToJwk(row: {
  keyId: string;
  encryptedPrivateKey: string;
  publicKeyPem: string;
}): Promise<JwkWithKid> {
  const privateKeyPem = decrypt(row.encryptedPrivateKey);
  // extractable: true is required so exportJWK can export the private key material
  const key = await importPKCS8(privateKeyPem, "RS256", { extractable: true });
  const jwk = await exportJWK(key);
  return {
    ...jwk,
    kid: row.keyId,
    alg: "RS256",
    use: "sig",
  } as JwkWithKid;
}

/**
 * Generate a new RSA-2048 signing key, store it as "active" in the DB,
 * and return the new DB row.
 */
export async function generateNewSigningKey(): Promise<typeof signingKeys.$inferSelect> {
  return generateAndStoreKey();
}
