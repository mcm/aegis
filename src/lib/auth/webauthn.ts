import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import Redis from 'ioredis';
import { getDb } from '../db/client';
import { webauthnCredentials } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import type { WebAuthnCredential } from '../db/schema';

const RP_ID = process.env.WEBAUTHN_RP_ID || 'localhost';
const RP_NAME = process.env.WEBAUTHN_RP_NAME || 'Aegis';
const ORIGIN = process.env.WEBAUTHN_ORIGIN || 'http://localhost:3000';

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  }
  return redisClient;
}

function challengeKey(userId: string): string {
  return `webauthn:challenge:${userId}`;
}

export async function getWebAuthnCredentials(userId: string): Promise<WebAuthnCredential[]> {
  const db = getDb();
  return db
    .select()
    .from(webauthnCredentials)
    .where(eq(webauthnCredentials.userId, userId));
}

export async function removeWebAuthnCredential(userId: string, credentialId: string): Promise<void> {
  const db = getDb();
  await db.delete(webauthnCredentials)
    .where(and(eq(webauthnCredentials.userId, userId), eq(webauthnCredentials.credentialId, credentialId)));
}

export async function generateRegistrationOptionsForUser(user: {
  id: string;
  email: string;
  displayName?: string | null;
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const existingCredentials = await getWebAuthnCredentials(user.id);

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: RP_ID,
    userName: user.email,
    userDisplayName: user.displayName || user.email,
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
    excludeCredentials: existingCredentials.map((cred) => ({
      id: cred.credentialId,
      transports: (cred.transports as AuthenticatorTransport[] | null) ?? undefined,
    })),
  });

  const redis = getRedis();
  await redis.setex(challengeKey(user.id), 60, options.challenge);

  return options;
}

export async function verifyRegistrationForUser(
  userId: string,
  deviceName: string,
  response: RegistrationResponseJSON
): Promise<{ verified: boolean; credentialId?: string }> {
  const redis = getRedis();
  const expectedChallenge = await redis.get(challengeKey(userId));

  if (!expectedChallenge) {
    return { verified: false };
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      requireUserVerification: false,
    });
  } catch (err) {
    console.error('[webauthn] Registration verification error:', err);
    return { verified: false };
  }

  if (!verification.verified || !verification.registrationInfo) {
    return { verified: false };
  }

  const { credential } = verification.registrationInfo;

  const db = getDb();
  await db.insert(webauthnCredentials).values({
    userId,
    credentialId: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    signCount: credential.counter,
    transports: credential.transports ?? [],
    deviceName: deviceName || null,
  });

  await redis.del(challengeKey(userId));

  return { verified: true, credentialId: credential.id };
}

export async function generateAuthenticationOptionsForUser(
  userId: string
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const userCreds = await getWebAuthnCredentials(userId);

  const options = await generateAuthenticationOptions({
    rpID: RP_ID,
    allowCredentials: userCreds.map((cred) => ({
      id: cred.credentialId,
      transports: (cred.transports as AuthenticatorTransport[] | null) ?? undefined,
    })),
    userVerification: 'preferred',
  });

  const redis = getRedis();
  await redis.setex(challengeKey(userId), 60, options.challenge);

  return options;
}

export async function verifyAuthenticationForUser(
  userId: string,
  response: AuthenticationResponseJSON
): Promise<{ verified: boolean }> {
  const redis = getRedis();
  const expectedChallenge = await redis.get(challengeKey(userId));

  if (!expectedChallenge) {
    return { verified: false };
  }

  // Find the matching credential
  const db = getDb();
  const credId = response.id;
  const credResults = await db
    .select()
    .from(webauthnCredentials)
    .where(eq(webauthnCredentials.credentialId, credId))
    .limit(1);

  const storedCred = credResults[0];
  if (!storedCred || storedCred.userId !== userId) {
    return { verified: false };
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      requireUserVerification: false,
      credential: {
        id: storedCred.credentialId,
        publicKey: isoBase64URL.toBuffer(storedCred.publicKey),
        counter: storedCred.signCount,
        transports: (storedCred.transports as AuthenticatorTransport[] | null) ?? undefined,
      },
    });
  } catch (err) {
    console.error('[webauthn] Authentication verification error:', err);
    return { verified: false };
  }

  if (!verification.verified) {
    return { verified: false };
  }

  // Update sign count
  const newCounter = verification.authenticationInfo.newCounter;
  await db
    .update(webauthnCredentials)
    .set({ signCount: newCounter })
    .where(eq(webauthnCredentials.credentialId, credId));

  await redis.del(challengeKey(userId));

  return { verified: true };
}
