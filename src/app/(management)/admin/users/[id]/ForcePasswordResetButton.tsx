"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function ForcePasswordResetButton({ userId }: { userId: string }) {
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");

  async function handleClick() {
    if (!confirm("Send a password reset email to this user?")) return;
    setStatus("loading");
    const res = await fetch(`/api/admin/users/${userId}/force-password-reset`, { method: "POST" });
    setStatus(res.ok ? "success" : "error");
    setTimeout(() => setStatus("idle"), 3000);
  }

  return (
    <div className="mt-4 flex items-center gap-3">
      <Button variant="outline" size="sm" onClick={handleClick} disabled={status === "loading"}>
        {status === "loading" ? "Sending..." : "Force Password Reset"}
      </Button>
      {status === "success" && <span className="text-sm text-green-600">Reset email sent.</span>}
      {status === "error" && <span className="text-sm text-destructive">Failed to send reset email.</span>}
    </div>
  );
}
