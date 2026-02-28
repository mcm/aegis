import Redis from 'ioredis';
import { getUserFactors } from '../../../lib/auth/mfa-policy';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import MfaWebAuthn from './mfa-webauthn';

interface Props {
  searchParams: Promise<{
    uid?: string;
    csrfToken?: string;
    methods?: string;
    error?: string;
  }>;
}

function getRedis(): Redis {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
}

export default async function MfaPage({ searchParams }: Props) {
  const { uid, csrfToken, error } = await searchParams;

  if (!uid) {
    return <div>Invalid MFA request. No interaction UID provided.</div>;
  }

  let userId: string | null = null;
  let hasWebAuthn = false;
  let hasTotp = false;

  const redis = getRedis();
  try {
    userId = await redis.get(`mfa:pending_login:${uid}`)
      ?? await redis.get(`portal:mfa:pending:${uid}`);
    if (userId) {
      const factors = await getUserFactors(userId);
      hasTotp = factors.totp;
      hasWebAuthn = factors.webauthn.length > 0;
    }
  } finally {
    await redis.quit();
  }

  if (!userId) {
    return <div>MFA session expired or invalid. Please log in again.</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-sm px-4">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold">Two-Factor Authentication</h1>
          <p className="text-muted-foreground text-sm mt-1">Please verify your identity to continue.</p>
        </div>
        <Card>
          <CardContent className="pt-6 space-y-6">
            {error === 'invalid_code' && (
              <Alert variant="destructive">
                <AlertDescription>Invalid verification code. Please try again.</AlertDescription>
              </Alert>
            )}
            {error === 'mfa_failed' && (
              <Alert variant="destructive">
                <AlertDescription>MFA verification failed. Please try again.</AlertDescription>
              </Alert>
            )}
            {error === 'expired' && (
              <Alert variant="destructive">
                <AlertDescription>Session expired. Please log in again.</AlertDescription>
              </Alert>
            )}

            {hasTotp && (
              <div>
                <h2 className="text-sm font-semibold mb-3">Authenticator App</h2>
                <form method="POST" action={`/interaction/${uid}/mfa`} className="space-y-4">
                  {csrfToken && (
                    <input type="hidden" name="csrf_token" value={csrfToken} />
                  )}
                  <input type="hidden" name="type" value="totp" />
                  <div className="space-y-1.5">
                    <Label htmlFor="code">Verification Code</Label>
                    <Input
                      id="code"
                      name="code"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="123456"
                      required
                      className="text-center text-xl tracking-widest font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" id="trust_device" name="trust_device" value="1" className="rounded" />
                    <label htmlFor="trust_device" className="text-sm cursor-pointer">Remember this device for 30 days</label>
                  </div>
                  <Button type="submit" className="w-full">Verify</Button>
                </form>
              </div>
            )}

            {hasTotp && hasWebAuthn && <Separator />}

            {hasWebAuthn && (
              <div>
                <h2 className="text-sm font-semibold mb-3">Security Key / Passkey</h2>
                <MfaWebAuthn uid={uid} csrfToken={csrfToken} />
              </div>
            )}

            {!hasTotp && !hasWebAuthn && (
              <p className="text-muted-foreground text-sm">
                No MFA methods configured. Please contact your administrator.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
