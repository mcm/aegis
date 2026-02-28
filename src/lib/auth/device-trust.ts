import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const DEVICE_TRUST_SECRET =
  process.env.DEVICE_TRUST_SECRET || 'dev-device-trust-secret';
const DEVICE_TRUST_TTL = 30 * 24 * 60 * 60; // 30 days in seconds

/**
 * Create a signed device trust cookie value for a user.
 * The cookie encodes `userId:deviceId` and an HMAC signature, base64-encoded.
 * Valid for 30 days. Store in the `aegis_device_trust` cookie to skip MFA on this device.
 */
export function createDeviceTrust(userId: string): { cookieValue: string; maxAge: number } {
  const deviceId = randomBytes(16).toString('hex');
  const payload = `${userId}:${deviceId}`;
  const sig = createHmac('sha256', DEVICE_TRUST_SECRET).update(payload).digest('hex');
  const cookieValue = Buffer.from(`${payload}:${sig}`).toString('base64');

  return { cookieValue, maxAge: DEVICE_TRUST_TTL };
}

/**
 * Validate a device trust cookie for the given user.
 * Returns true only if the HMAC signature is valid and the payload belongs to userId.
 */
export function validateDeviceTrust(cookieValue: string, userId: string): boolean {
  try {
    const decoded = Buffer.from(cookieValue, 'base64').toString('utf8');

    // Split on last ':' to separate sig from payload
    const lastColon = decoded.lastIndexOf(':');
    if (lastColon === -1) return false;

    const payload = decoded.slice(0, lastColon);
    const sig = decoded.slice(lastColon + 1);

    // Verify HMAC
    const expectedSig = createHmac('sha256', DEVICE_TRUST_SECRET).update(payload).digest('hex');
    const sigBuffer = Buffer.from(sig, 'hex');
    const expectedBuffer = Buffer.from(expectedSig, 'hex');

    if (sigBuffer.length !== expectedBuffer.length) return false;
    if (!timingSafeEqual(sigBuffer, expectedBuffer)) return false;

    // Check payload starts with userId:
    if (!payload.startsWith(`${userId}:`)) return false;

    return true;
  } catch {
    return false;
  }
}
