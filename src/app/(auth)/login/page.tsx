import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import LoginWebAuthn from './login-webauthn';

interface Props {
  searchParams: Promise<{ uid?: string; error?: string; csrfToken?: string; locked?: string }>;
}

export default async function LoginPage({ searchParams }: Props) {
  const { uid, error, csrfToken, locked } = await searchParams;

  if (!uid) {
    return (
      <div>Invalid login request. No interaction UID provided.</div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-sm px-4">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold">Aegis</h1>
          <p className="text-muted-foreground text-sm mt-1">Sign in to your account</p>
        </div>
        <Card>
          <CardContent className="pt-6">
            {error === "invalid_credentials" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Invalid email or password. Please try again.</AlertDescription>
              </Alert>
            )}
            {error === "rate_limited" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Too many login attempts. Please try again later.</AlertDescription>
              </Alert>
            )}
            {locked === "1" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>
                  Your account has been temporarily locked due to too many failed attempts. Please try again later.
                </AlertDescription>
              </Alert>
            )}
            {error === "csrf_invalid" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Security validation failed. Please try again.</AlertDescription>
              </Alert>
            )}

            <form method="POST" action={`/interaction/${uid}/login`} className="space-y-4">
              {csrfToken && (
                <input type="hidden" name="csrf_token" value={csrfToken} />
              )}
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email webauthn"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                />
              </div>
              <Button type="submit" className="w-full">Sign In</Button>
            </form>
          </CardContent>
        </Card>
        <p className="mt-4 text-center text-sm">
          <a href="/reset-password" className="text-primary hover:underline">Forgot password?</a>
        </p>
        <LoginWebAuthn uid={uid} />
      </div>
    </div>
  );
}
