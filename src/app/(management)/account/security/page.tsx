"use client";

import { useState, useEffect, useRef } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface WebAuthnCredential {
  id: string;
  credentialId: string;
  deviceName: string | null;
  createdAt: string;
}

type DialogState =
  | { type: "totp-remove" }
  | { type: "webauthn-register" }
  | { type: "webauthn-remove"; credentialId: string; deviceName: string | null }
  | null;

// Password change section
function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 12) {
      setError("New password must be at least 12 characters.");
      return;
    }
    if (newPassword.length > 128) {
      setError("Password must be 128 characters or fewer.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "An error occurred. Please try again.");
      } else {
        setSuccess("Password changed successfully.");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <h2 className="text-lg font-semibold">Change Password</h2>
      </CardHeader>
      <CardContent>
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {success && (
          <Alert variant="success" className="mb-4">
            <AlertDescription>{success}</AlertDescription>
          </Alert>
        )}
        <form onSubmit={handleSubmit} className="space-y-4 max-w-sm">
          <div className="space-y-1.5">
            <Label htmlFor="currentPassword">Current password</Label>
            <Input
              id="currentPassword"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="newPassword">New password</Label>
            <Input
              id="newPassword"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <Input
              id="confirmPassword"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading ? "Saving..." : "Change password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function AccountSecurityPage() {
  const [totpEnrolled, setTotpEnrolled] = useState(false);
  const [webauthnCredentials, setWebauthnCredentials] = useState<WebAuthnCredential[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [totpQr, setTotpQr] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpMsg, setTotpMsg] = useState("");
  const [webauthnMsg, setWebauthnMsg] = useState("");

  // Dialog state
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogPassword, setDialogPassword] = useState("");
  const [dialogDeviceName, setDialogDeviceName] = useState("");
  const [dialogLoading, setDialogLoading] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const deviceNameInputRef = useRef<HTMLInputElement>(null);

  function openDialog(state: DialogState) {
    setDialog(state);
    setDialogPassword("");
    setDialogDeviceName("");
    setDialogError("");
    setDialogLoading(false);
  }

  function closeDialog() {
    setDialog(null);
    setDialogPassword("");
    setDialogDeviceName("");
    setDialogError("");
    setDialogLoading(false);
  }

  async function loadData() {
    try {
      const res = await fetch("/api/auth/security-status");
      if (res.ok) {
        const data = await res.json();
        setTotpEnrolled(data.totpEnrolled);
        setWebauthnCredentials(data.webauthnCredentials ?? []);
      }
    } catch {
      // ignore
    } finally {
      setPageLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleTotpEnrollStart() {
    setTotpMsg("");
    try {
      const res = await fetch("/api/auth/totp/enroll-init", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setTotpMsg(data.error ?? "Failed to start enrollment.");
        return;
      }
      setTotpQr(data.qrDataUrl);
    } catch {
      setTotpMsg("Network error.");
    }
  }

  async function handleTotpEnrollConfirm(e: React.FormEvent) {
    e.preventDefault();
    setTotpMsg("");
    try {
      const res = await fetch("/api/auth/totp/enroll-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTotpMsg(data.error ?? "Verification failed.");
        return;
      }
      setTotpEnrolled(true);
      setTotpQr(null);
      setTotpCode("");
      setTotpMsg("Authenticator app enrolled successfully.");
    } catch {
      setTotpMsg("Network error.");
    }
  }

  async function handleTotpRemoveConfirm() {
    setDialogError("");
    setDialogLoading(true);
    try {
      const res = await fetch("/api/auth/totp/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: dialogPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        setDialogError(data.error ?? "Failed to remove TOTP.");
        return;
      }
      closeDialog();
      setTotpEnrolled(false);
      setTotpMsg("Authenticator app removed.");
    } catch {
      setDialogError("Network error. Please try again.");
    } finally {
      setDialogLoading(false);
    }
  }

  async function handleWebAuthnRegisterConfirm() {
    setDialogError("");
    setDialogLoading(true);
    try {
      const optionsRes = await fetch("/api/auth/webauthn/registration-options");
      if (!optionsRes.ok) {
        const d = await optionsRes.json();
        setDialogError(d.error ?? "Failed to get registration options.");
        return;
      }
      const options: PublicKeyCredentialCreationOptionsJSON = await optionsRes.json();
      const registrationResponse = await startRegistration({ optionsJSON: options });

      const verifyRes = await fetch("/api/auth/webauthn/verify-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: dialogDeviceName.trim() || "Security Key",
          response: registrationResponse,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.verified) {
        setDialogError(verifyData.error ?? "Registration failed.");
        return;
      }
      closeDialog();
      setWebauthnMsg("Security key registered successfully.");
      await loadData();
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setDialogError("Registration was cancelled or timed out.");
      } else {
        setDialogError("Registration failed. Please try again.");
      }
    } finally {
      setDialogLoading(false);
    }
  }

  async function handleWebAuthnRemoveConfirm() {
    if (dialog?.type !== "webauthn-remove") return;
    setDialogError("");
    setDialogLoading(true);
    try {
      const res = await fetch("/api/auth/webauthn/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentialId: dialog.credentialId, password: dialogPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        setDialogError(data.error ?? "Failed to remove key.");
        return;
      }
      closeDialog();
      setWebauthnMsg("Security key removed.");
      await loadData();
    } catch {
      setDialogError("Network error. Please try again.");
    } finally {
      setDialogLoading(false);
    }
  }

  if (pageLoading) {
    return <div className="p-6">Loading...</div>;
  }

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold mb-6">Security Settings</h1>

      <PasswordSection />

      {/* TOTP Section */}
      <Card className="mb-6">
        <CardHeader>
          <h2 className="text-lg font-semibold">Authenticator App (TOTP)</h2>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm mb-4">
            {totpEnrolled
              ? "An authenticator app is enrolled on your account."
              : "No authenticator app enrolled. Add one for extra security."}
          </p>

          {totpMsg && (
            <Alert variant={totpMsg.includes("successfully") || totpMsg.includes("removed") ? "success" : "destructive"} className="mb-4">
              <AlertDescription>{totpMsg}</AlertDescription>
            </Alert>
          )}

          {totpEnrolled ? (
            <Button variant="destructive" onClick={() => openDialog({ type: "totp-remove" })}>
              Remove Authenticator App
            </Button>
          ) : totpQr ? (
            <div className="space-y-4">
              <p className="text-sm">Scan this QR code with your authenticator app:</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={totpQr} alt="TOTP QR Code" className="block mb-2" />
              <form onSubmit={handleTotpEnrollConfirm} className="flex gap-2 items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="totpCode">Enter 6-digit code</Label>
                  <Input
                    id="totpCode"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="123456"
                    className="w-32 font-mono text-center tracking-widest"
                  />
                </div>
                <Button type="submit">Verify &amp; Enroll</Button>
                <Button type="button" variant="outline" onClick={() => setTotpQr(null)}>Cancel</Button>
              </form>
            </div>
          ) : (
            <Button onClick={handleTotpEnrollStart}>Add Authenticator App</Button>
          )}
        </CardContent>
      </Card>

      {/* WebAuthn Section */}
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">Security Keys &amp; Passkeys (WebAuthn)</h2>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm mb-4">
            Use a hardware security key, Touch ID, Face ID, or Windows Hello as a second factor.
          </p>

          {webauthnMsg && (
            <Alert variant={webauthnMsg.includes("successfully") || webauthnMsg.includes("removed") ? "success" : "destructive"} className="mb-4">
              <AlertDescription>{webauthnMsg}</AlertDescription>
            </Alert>
          )}

          {webauthnCredentials.length === 0 ? (
            <p className="text-muted-foreground text-sm mb-4">No security keys enrolled.</p>
          ) : (
            <div className="rounded-md border mb-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Device Name</TableHead>
                    <TableHead>Added</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {webauthnCredentials.map((cred) => (
                    <TableRow key={cred.id}>
                      <TableCell>{cred.deviceName ?? "Security Key"}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {new Date(cred.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => openDialog({ type: "webauthn-remove", credentialId: cred.credentialId, deviceName: cred.deviceName })}
                        >
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <Button onClick={() => openDialog({ type: "webauthn-register" })}>Register New Key</Button>
        </CardContent>
      </Card>

      {/* Remove TOTP Dialog */}
      <Dialog open={dialog?.type === "totp-remove"} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent onOpenAutoFocus={(e) => { e.preventDefault(); passwordInputRef.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>Remove Authenticator App</DialogTitle>
            <DialogDescription>
              Enter your current password to confirm. You can re-enroll later.
            </DialogDescription>
          </DialogHeader>
          {dialogError && (
            <Alert variant="destructive">
              <AlertDescription>{dialogError}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="totp-remove-password">Current password</Label>
            <Input
              id="totp-remove-password"
              ref={passwordInputRef}
              type="password"
              value={dialogPassword}
              onChange={(e) => setDialogPassword(e.target.value)}
              autoComplete="current-password"
              onKeyDown={(e) => { if (e.key === "Enter") handleTotpRemoveConfirm(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} disabled={dialogLoading}>Cancel</Button>
            <Button variant="destructive" onClick={handleTotpRemoveConfirm} disabled={!dialogPassword || dialogLoading}>
              {dialogLoading ? "Removing..." : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Register WebAuthn Dialog */}
      <Dialog open={dialog?.type === "webauthn-register"} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent onOpenAutoFocus={(e) => { e.preventDefault(); deviceNameInputRef.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>Register Security Key</DialogTitle>
            <DialogDescription>
              Give this key a name so you can identify it later, then follow your browser's prompt to register.
            </DialogDescription>
          </DialogHeader>
          {dialogError && (
            <Alert variant="destructive">
              <AlertDescription>{dialogError}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="webauthn-device-name">Device name (optional)</Label>
            <Input
              id="webauthn-device-name"
              ref={deviceNameInputRef}
              type="text"
              value={dialogDeviceName}
              onChange={(e) => setDialogDeviceName(e.target.value)}
              placeholder="e.g. YubiKey, MacBook Touch ID"
              onKeyDown={(e) => { if (e.key === "Enter") handleWebAuthnRegisterConfirm(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} disabled={dialogLoading}>Cancel</Button>
            <Button onClick={handleWebAuthnRegisterConfirm} disabled={dialogLoading}>
              {dialogLoading ? "Registering..." : "Register Key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove WebAuthn Dialog */}
      <Dialog open={dialog?.type === "webauthn-remove"} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent onOpenAutoFocus={(e) => { e.preventDefault(); passwordInputRef.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>Remove Security Key</DialogTitle>
            <DialogDescription>
              {dialog?.type === "webauthn-remove" && (
                <>Remove <strong>{dialog.deviceName ?? "this key"}</strong>? Enter your current password to confirm.</>
              )}
            </DialogDescription>
          </DialogHeader>
          {dialogError && (
            <Alert variant="destructive">
              <AlertDescription>{dialogError}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="webauthn-remove-password">Current password</Label>
            <Input
              id="webauthn-remove-password"
              ref={passwordInputRef}
              type="password"
              value={dialogPassword}
              onChange={(e) => setDialogPassword(e.target.value)}
              autoComplete="current-password"
              onKeyDown={(e) => { if (e.key === "Enter") handleWebAuthnRemoveConfirm(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} disabled={dialogLoading}>Cancel</Button>
            <Button variant="destructive" onClick={handleWebAuthnRemoveConfirm} disabled={!dialogPassword || dialogLoading}>
              {dialogLoading ? "Removing..." : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
