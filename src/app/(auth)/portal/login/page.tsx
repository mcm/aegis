import { cookies } from "next/headers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface Props {
  searchParams: Promise<{ error?: string }>;
}

export default async function PortalLoginPage({ searchParams }: Props) {
  const { error } = await searchParams;

  // Read CSRF token from the HttpOnly cookie set by server.ts.
  // The cookie holds "token.signature"; the form field only needs the raw token.
  const cookieStore = await cookies();
  const csrfCookie = cookieStore.get("aegis_csrf")?.value ?? "";
  const csrfToken = csrfCookie.includes(".")
    ? csrfCookie.slice(0, csrfCookie.lastIndexOf("."))
    : "";

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-sm px-4">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold">Aegis</h1>
          <p className="text-muted-foreground text-sm mt-1">Sign in to the admin portal</p>
        </div>
        <Card>
          <CardContent className="pt-6">
            {error === "invalid_credentials" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Invalid email or password.</AlertDescription>
              </Alert>
            )}
            {error === "rate_limited" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Too many attempts. Please wait and try again.</AlertDescription>
              </Alert>
            )}
            {error === "locked" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Account temporarily locked due to too many failed attempts.</AlertDescription>
              </Alert>
            )}
            {error === "csrf" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>Security validation failed. Please try again.</AlertDescription>
              </Alert>
            )}
            {error === "server_error" && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>An unexpected error occurred. Please try again.</AlertDescription>
              </Alert>
            )}

            <form method="POST" action="/portal/login" className="space-y-4">
              <input type="hidden" name="csrf_token" value={csrfToken} />
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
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
      </div>
    </div>
  );
}
