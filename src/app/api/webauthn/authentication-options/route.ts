export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import Redis from 'ioredis';
import { generateAuthenticationOptionsForUser } from '../../../../lib/auth/webauthn';
import { generateAuthenticationOptions } from '@simplewebauthn/server';

const RP_ID = process.env.WEBAUTHN_RP_ID || 'localhost';

function getRedis(): Redis {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const uid = searchParams.get('uid');

  const redis = getRedis();
  let userId: string | null = null;

  try {
    if (uid) {
      userId = await redis.get(`mfa:pending_login:${uid}`)
        ?? await redis.get(`portal:mfa:pending:${uid}`);
    }
  } finally {
    await redis.quit();
  }

  try {
    if (userId) {
      // Authenticated user with pending MFA
      const options = await generateAuthenticationOptionsForUser(userId);
      return NextResponse.json(options);
    } else {
      // Discoverable credential / conditional mediation (no userId known yet)
      const options = await generateAuthenticationOptions({
        rpID: RP_ID,
        allowCredentials: [], // empty = discoverable
        userVerification: 'preferred',
      });
      return NextResponse.json(options);
    }
  } catch (err) {
    console.error('[webauthn] Failed to generate authentication options:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
