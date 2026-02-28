"use client";

import { useEffect } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';

interface Props {
  uid: string;
}

export default function LoginWebAuthn({ uid }: Props) {
  useEffect(() => {
    async function tryConditionalAuth() {
      try {
        // Check if browser supports conditional mediation (passkey autofill)
        const isAvailable =
          typeof PublicKeyCredential !== 'undefined' &&
          typeof (PublicKeyCredential as any).isConditionalMediationAvailable === 'function' &&
          (await (PublicKeyCredential as any).isConditionalMediationAvailable());

        if (!isAvailable) return;

        // Fetch authentication options (no userId — discoverable credentials)
        const optionsRes = await fetch(
          `/api/webauthn/authentication-options?uid=${encodeURIComponent(uid)}`
        );
        if (!optionsRes.ok) return;

        const optionsJSON = await optionsRes.json();

        // Start conditional authentication (browser autofill)
        const assertionResponse = await startAuthentication({
          optionsJSON,
          useBrowserAutofill: true,
        });

        // POST to conditional auth endpoint
        const verifyRes = await fetch('/api/webauthn/conditional-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid, response: assertionResponse }),
        });

        if (verifyRes.ok) {
          const result = await verifyRes.json();
          if (result.redirect) {
            window.location.href = result.redirect;
          }
        }
      } catch {
        // Silently fail — conditional auth is optional
      }
    }

    tryConditionalAuth();
  }, [uid]);

  // This component renders nothing visible — it just enables passkey autofill
  return null;
}
