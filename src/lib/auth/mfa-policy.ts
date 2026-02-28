import { getDb } from '../db/client';
import { totpCredentials, webauthnCredentials } from '../db/schema';
import { eq } from 'drizzle-orm';
import { getUserGroups } from '../db/groups';
import type { WebAuthnCredential } from '../db/schema';

/**
 * Determine whether MFA is required for a user at login time.
 *
 * Evaluation order:
 * 1. GLOBAL_MFA_POLICY=required → always required
 * 2. GLOBAL_MFA_POLICY=none → never required
 * 3. GLOBAL_MFA_POLICY=optional (default) → required if user belongs to any group
 *    with mfaPolicy="required"
 */
export async function evaluateMfaRequired(
  userId: string,
  groups: string[]
): Promise<{ required: boolean; reason: string }> {
  const policy = process.env.GLOBAL_MFA_POLICY || 'optional';

  if (policy === 'required') {
    return { required: true, reason: 'global_policy' };
  }

  if (policy === 'none') {
    return { required: false, reason: 'global_policy_none' };
  }

  // Check user-level mfaEnforced flag
  const { getUserById } = await import('../db/users');
  const user = await getUserById(userId);
  if (user?.mfaEnforced) {
    return { required: true, reason: 'user_enforced' };
  }

  // policy === 'optional' — check per-group policy
  if (groups.length === 0) {
    return { required: false, reason: 'no_groups' };
  }

  // Get the actual group objects to check mfaPolicy
  const userGroupObjects = await getUserGroups(userId);
  const hasRequiredGroup = userGroupObjects.some((g) => g.mfaPolicy === 'required');

  if (hasRequiredGroup) {
    return { required: true, reason: 'group_policy' };
  }

  return { required: false, reason: 'optional' };
}

/**
 * Return the enrolled MFA factors for a user.
 * `totp` is true if a TOTP credential exists. `webauthn` is the list of registered keys.
 */
export async function getUserFactors(
  userId: string
): Promise<{ totp: boolean; webauthn: WebAuthnCredential[] }> {
  const db = getDb();

  const [totpResult, webauthnResult] = await Promise.all([
    db.select().from(totpCredentials).where(eq(totpCredentials.userId, userId)).limit(1),
    db.select().from(webauthnCredentials).where(eq(webauthnCredentials.userId, userId)),
  ]);

  return {
    totp: totpResult.length > 0,
    webauthn: webauthnResult,
  };
}

/** Returns true if the user has at least one enrolled MFA factor (TOTP or WebAuthn). */
export async function hasAnyMfaFactor(userId: string): Promise<boolean> {
  const factors = await getUserFactors(userId);
  return factors.totp || factors.webauthn.length > 0;
}
