import Redis from 'ioredis';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import EnrollWebAuthn from './enroll-webauthn';

interface Props {
  searchParams: Promise<{
    uid?: string;
    csrfToken?: string;
    error?: string;
  }>;
}

interface PendingTotp {
  secret: string;
  uri: string;
  qrDataUrl: string;
}

function getRedis(): Redis {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
}

export default async function EnrollMfaPage({ searchParams }: Props) {
  const { uid, csrfToken, error } = await searchParams;

  if (!uid) {
    return <div>Invalid enrollment request. No interaction UID provided.</div>;
  }

  let pendingTotp: PendingTotp | null = null;

  const redis = getRedis();
  try {
    const pendingData = await redis.get(`mfa:pending_totp:${uid}`);
    if (pendingData) {
      pendingTotp = JSON.parse(pendingData);
    }
  } finally {
    await redis.quit();
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-md px-4">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold">Set Up Two-Factor Authentication</h1>
          <p className="text-muted-foreground text-sm mt-1">Protect your account with an additional verification step.</p>
        </div>
        <Card>
          <CardContent className="pt-6">
            {error === 'invalid_code' && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Invalid verification code. Please try again.</AlertDescription>
              </Alert>
            )}
            {error === 'enrollment_failed' && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Enrollment failed. Please try again.</AlertDescription>
              </Alert>
            )}

            {pendingTotp ? (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold mb-2">Scan QR Code</h2>
                  <p className="text-muted-foreground text-sm mb-4">
                    Scan this QR code with your authenticator app (e.g., Google Authenticator, Authy).
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingTotp.qrDataUrl}
                    alt="TOTP QR Code"
                    className="block mx-auto w-48 h-48 mb-4"
                  />
                  <p className="text-xs text-muted-foreground text-center break-all">
                    Or enter this key manually: <strong>{pendingTotp.secret}</strong>
                  </p>
                </div>

                <form method="POST" action={`/interaction/${uid}/enroll-mfa`} className="space-y-4">
                  {csrfToken && (
                    <input type="hidden" name="csrf_token" value={csrfToken} />
                  )}
                  <input type="hidden" name="type" value="totp" />
                  <div className="space-y-1.5">
                    <Label htmlFor="code">Enter Verification Code to Confirm</Label>
                    <Input
                      id="code"
                      name="code"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="000000"
                      required
                      className="text-center text-xl tracking-widest font-mono"
                    />
                  </div>
                  <Button type="submit" className="w-full">Confirm Setup</Button>
                </form>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="text-base font-semibold">Choose a method</h2>

                <form method="POST" action={`/interaction/${uid}/enroll-totp-init`}>
                  {csrfToken && (
                    <input type="hidden" name="csrf_token" value={csrfToken} />
                  )}
                  <button
                    type="submit"
                    className="w-full p-4 bg-muted border-2 border-border rounded-lg cursor-pointer text-left hover:bg-muted/80 transition-colors"
                  >
                    <strong className="block">Authenticator App</strong>
                    <span className="text-sm text-muted-foreground">Use Google Authenticator, Authy, or similar</span>
                  </button>
                </form>

                <div>
                  <h3 className="text-sm font-medium mb-3">Security Key / Passkey</h3>
                  <EnrollWebAuthn uid={uid} csrfToken={csrfToken} />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
