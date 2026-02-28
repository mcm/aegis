"use client";

import { Button } from "@/components/ui/button";

interface ConfirmRevokeSessionProps {
  sessionId: string;
  action: (formData: FormData) => Promise<void>;
}

export function ConfirmRevokeSession({ sessionId, action }: ConfirmRevokeSessionProps) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm("Revoke this session? The device will be signed out.")) e.preventDefault();
      }}
      className="shrink-0"
    >
      <input type="hidden" name="sessionId" value={sessionId} />
      <Button type="submit" variant="outline" size="sm" className="text-destructive border-destructive hover:bg-destructive/10">
        Revoke
      </Button>
    </form>
  );
}
