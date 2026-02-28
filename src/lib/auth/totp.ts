import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { createHash } from 'crypto';
import { encrypt, decrypt } from '../security/encryption';
import { getDb } from '../db/client';
import { totpCredentials } from '../db/schema';
import { eq } from 'drizzle-orm';
import Redis from 'ioredis';

let redisClient: Redis | null = null;
function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  }
  return redisClient;
}

function getTotpEncryptionKey(): string {
  return process.env.TOTP_ENCRYPTION_SECRET || process.env.SIGNING_KEY_ENCRYPTION_SECRET || 'dev-totp-encryption-secret-32chr!';
}

// Override encryption to use TOTP_ENCRYPTION_SECRET
function encryptTotp(plaintext: string): string {
  // We reuse the encrypt function from encryption.ts but with TOTP secret context
  // The encrypt function reads SIGNING_KEY_ENCRYPTION_SECRET, so we temporarily
  // use a wrapper that uses the TOTP secret
  const { createCipheriv, createHash: cryptoCreateHash, randomBytes } = require('crypto');
  const ALGORITHM = 'aes-256-gcm';
  const IV_LENGTH = 12;
  const key = cryptoCreateHash('sha256').update(getTotpEncryptionKey()).digest();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptTotp(encryptedBase64: string): string {
  const { createDecipheriv, createHash: cryptoCreateHash } = require('crypto');
  const ALGORITHM = 'aes-256-gcm';
  const IV_LENGTH = 12;
  const TAG_LENGTH = 16;
  const key = cryptoCreateHash('sha256').update(getTotpEncryptionKey()).digest();
  const data = Buffer.from(encryptedBase64, 'base64');
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Generate a new TOTP secret for a user.
 * Returns the raw base32 secret, the otpauth:// URI for authenticator apps,
 * and a base64 PNG QR code data URL for display in the enrollment UI.
 */
export async function generateSecret(userEmail: string): Promise<{ secret: string; uri: string; qrDataUrl: string }> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'Aegis',
    label: userEmail,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const uri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(uri);

  return {
    secret: secret.base32,
    uri,
    qrDataUrl,
  };
}

/**
 * Verify a 6-digit TOTP code against a base32 secret.
 * Accepts codes from a ±1 time-step window (30 seconds per step) to tolerate clock skew.
 */
export function verifyCode(secretBase32: string, code: string): boolean {
  const totp = new OTPAuth.TOTP({
    issuer: 'Aegis',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const result = totp.validate({ token: code, window: 1 });
  return result !== null;
}

/**
 * Verify a 6-digit TOTP code with replay-attack protection.
 * Once a code is successfully verified it is stored in Redis for 90 seconds
 * (the full ±1 window) so that the same code cannot be reused within that window.
 *
 * @param userId      The user's account ID — used to namespace the replay key.
 * @param secretBase32 The user's TOTP secret.
 * @param code        The 6-digit code submitted by the user.
 */
export async function verifyCodeSafe(userId: string, secretBase32: string, code: string): Promise<boolean> {
  const totp = new OTPAuth.TOTP({
    issuer: 'Aegis',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const result = totp.validate({ token: code, window: 1 });
  if (result === null) return false;

  // Check replay: has this exact code already been used by this user?
  const redis = getRedis();
  const replayKey = `totp:used:${userId}:${code}`;
  const alreadyUsed = await redis.get(replayKey);
  if (alreadyUsed) return false;

  // Mark as used for 90 seconds (covers the ±1 step window on each side)
  await redis.setex(replayKey, 90, '1');
  return true;
}

/**
 * Persist an encrypted TOTP secret for a user. Creates or replaces the existing credential.
 */
export async function enrollTotp(userId: string, secretBase32: string): Promise<void> {
  const db = getDb();
  const encryptedSecret = encryptTotp(secretBase32);

  // Check if a TOTP credential already exists for this user
  const existing = await db
    .select()
    .from(totpCredentials)
    .where(eq(totpCredentials.userId, userId))
    .limit(1);

  if (existing.length > 0) {
    // Update existing credential
    await db
      .update(totpCredentials)
      .set({ encryptedSecret })
      .where(eq(totpCredentials.userId, userId));
  } else {
    // Insert new credential
    await db.insert(totpCredentials).values({
      userId,
      encryptedSecret,
    });
  }
}

/**
 * Retrieve and decrypt the stored TOTP secret for a user.
 * Returns null if the user has no enrolled TOTP credential.
 */
export async function verifyAndGetTotpSecret(userId: string): Promise<string | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(totpCredentials)
    .where(eq(totpCredentials.userId, userId))
    .limit(1);

  if (!result[0]) return null;
  return decryptTotp(result[0].encryptedSecret);
}

export async function removeTotpCredential(userId: string): Promise<void> {
  const db = getDb();
  await db.delete(totpCredentials).where(eq(totpCredentials.userId, userId));
}

export async function updateTotpLastUsed(userId: string): Promise<void> {
  const db = getDb();
  await db
    .update(totpCredentials)
    .set({ lastUsedAt: new Date() })
    .where(eq(totpCredentials.userId, userId));
}
