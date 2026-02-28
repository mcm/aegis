"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface FlashSecretProps {
  clientId: string;
}

export function FlashSecret({ clientId }: FlashSecretProps) {
  const [secret, setSecret] = useState<string | null>(null);
  const [fetched, setFetched] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/flash-secret?clientId=${encodeURIComponent(clientId)}`)
      .then((r) => r.json())
      .then((data: { secret: string | null }) => {
        if (!cancelled) {
          setSecret(data.secret ?? null);
          setFetched(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFetched(true);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!fetched) {
    return (
      <Alert className="bg-yellow-50 border-yellow-200 text-yellow-800 mb-6">
        <AlertDescription>Loading client secret...</AlertDescription>
      </Alert>
    );
  }

  if (!secret) {
    return (
      <Alert variant="destructive" className="mb-6">
        <AlertDescription>Client secret has expired or was already retrieved. It cannot be shown again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <Alert className="bg-yellow-50 border-yellow-200 text-yellow-800 mb-6">
      <AlertTitle>Client Secret (shown once — copy it now)</AlertTitle>
      <AlertDescription>
        <div className="font-mono text-sm bg-white text-foreground p-3 rounded border border-yellow-200 mt-2 break-all">
          {secret}
        </div>
        <p className="text-sm mt-2">This secret will not be shown again. Store it securely now.</p>
      </AlertDescription>
    </Alert>
  );
}
