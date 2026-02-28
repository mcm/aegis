"use client";

import { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface Props {
  uid: string;
  csrfToken?: string;
}

export default function EnrollWebAuthn({ uid, csrfToken }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deviceName, setDeviceName] = useState('');

  async function handleEnroll() {
    setError(null);
    setLoading(true);

    try {
      // Fetch registration options
      const optionsRes = await fetch(`/api/webauthn/registration-options?uid=${encodeURIComponent(uid)}`);
      if (!optionsRes.ok) {
        throw new Error('Failed to get registration options');
      }
      const optionsJSON = await optionsRes.json();

      // Start registration
      const registrationResponse = await startRegistration({ optionsJSON });

      // POST to /interaction/:uid/enroll-mfa
      const verifyRes = await fetch(`/interaction/${uid}/enroll-mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'webauthn',
          csrf_token: csrfToken,
          deviceName: deviceName || 'My Security Key',
          response: registrationResponse,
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
        setError('Registration failed. Please try again.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Registration was cancelled or timed out.');
      } else {
        setError('Security key registration failed. Please try again.');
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
      <div className="space-y-1.5">
        <Label htmlFor="device-name">Device name (optional)</Label>
        <Input
          id="device-name"
          type="text"
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
          placeholder="e.g. My YubiKey"
        />
      </div>
      <Button onClick={handleEnroll} disabled={loading} className="w-full">
        {loading ? 'Registering...' : 'Register Security Key / Passkey'}
      </Button>
    </div>
  );
}
