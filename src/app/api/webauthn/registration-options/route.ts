export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import Redis from 'ioredis';
import { generateRegistrationOptionsForUser } from '../../../../lib/auth/webauthn';
import { getUserById } from '../../../../lib/db/users';

function getRedis(): Redis {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const uid = searchParams.get('uid');

  if (!uid) {
    return NextResponse.json({ error: 'Missing uid' }, { status: 400 });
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

  const user = await getUserById(userId);
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  try {
    const options = await generateRegistrationOptionsForUser({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    });

    return NextResponse.json(options);
  } catch (err) {
    console.error('[webauthn] Failed to generate registration options:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
