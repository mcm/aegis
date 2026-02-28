export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import Redis from 'ioredis';
import { verifyRegistrationForUser } from '../../../../lib/auth/webauthn';

function getRedis(): Redis {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
}

export async function POST(request: NextRequest) {
  let body: { uid?: string; deviceName?: string; response?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { uid, deviceName, response } = body;

  if (!uid || !response) {
    return NextResponse.json({ error: 'Missing uid or response' }, { status: 400 });
  }

  const redis = getRedis();
  let userId: string | null = null;

  try {
    userId = await redis.get(`mfa:pending_login:${uid}`);
  } finally {
    await redis.quit();
  }

  if (!userId) {
    return NextResponse.json({ error: 'Session expired or not found' }, { status: 404 });
  }

  try {
    const result = await verifyRegistrationForUser(
      userId,
      deviceName || 'Security Key',
      response as any
    );

    if (result.verified) {
      // Mark as webauthn verified
      const redis2 = getRedis();
      try {
        await redis2.setex(`mfa:webauthn_verified:${uid}`, 300, '1');
      } finally {
        await redis2.quit();
      }
    }

    return NextResponse.json({ verified: result.verified });
  } catch (err) {
    console.error('[webauthn] Registration verification failed:', err);
    return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
  }
}
