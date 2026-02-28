"use client";

import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface Props {
  uid: string;
  csrfToken?: string;
}

export default function MfaWebAuthn({ uid, csrfToken }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleWebAuthn() {
    setError(null);
    setLoading(true);

    try {
      // Fetch authentication options
      const optionsRes = await fetch(`/api/webauthn/authentication-options?uid=${encodeURIComponent(uid)}`);
      if (!optionsRes.ok) {
        throw new Error('Failed to get authentication options');
      }
      const optionsJSON = await optionsRes.json();

      // Start authentication
      const assertionResponse = await startAuthentication({ optionsJSON });

      // POST to /interaction/:uid/mfa with type=webauthn
      const verifyRes = await fetch(`/interaction/${uid}/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'webauthn',
          csrf_token: csrfToken,
          response: assertionResponse,
        }),
      });

      if (verifyRes.redirected) {
        window.location.href = verifyRes.url;
        return;
      }

      const result = await verifyRes.json();
      if (result.redirect) {
        window.location.href = result.redirect;
      } else if (!result.verified) {
        setError('WebAuthn verification failed. Please try again.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Authentication was cancelled or timed out.');
      } else {
        setError('WebAuthn authentication failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button onClick={handleWebAuthn} disabled={loading} className="w-full">
        {loading ? 'Verifying...' : 'Use Security Key / Passkey'}
      </Button>
    </div>
  );
}
