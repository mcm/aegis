import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface Props {
  searchParams: Promise<{ uid?: string; csrfToken?: string }>;
}

export default async function ConsentPage({ searchParams }: Props) {
  const { uid, csrfToken } = await searchParams;

  if (!uid) {
    return <div>Invalid consent request.</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-sm px-4">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold">Authorize Application</h1>
          <p className="text-muted-foreground text-sm mt-1">An application is requesting access to your account.</p>
        </div>
        <Card>
          <CardContent className="pt-6">
            <form method="POST" action={`/interaction/${uid}/consent`}>
              {csrfToken && (
                <input type="hidden" name="csrf_token" value={csrfToken} />
              )}
              <input
                type="hidden"
                name="scopes"
                value="openid profile email groups"
              />
              <div className="flex gap-3 mt-2">
                <Button type="submit" className="flex-1">Allow</Button>
                <Button variant="outline" asChild className="flex-1">
                  <a href="/">Deny</a>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
