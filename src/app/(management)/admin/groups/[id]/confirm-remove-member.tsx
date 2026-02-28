"use client";

import { Button } from "@/components/ui/button";

interface ConfirmRemoveMemberProps {
  groupId: string;
  userId: string;
  memberEmail: string;
  action: (formData: FormData) => Promise<void>;
}

export function ConfirmRemoveMember({ groupId, userId, memberEmail, action }: ConfirmRemoveMemberProps) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Remove member "${memberEmail}" from this group?`)) e.preventDefault();
      }}
      className="inline"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="userId" value={userId} />
      <Button type="submit" variant="ghost" size="sm" className="text-destructive hover:text-destructive h-auto py-1 px-2">
        Remove
      </Button>
    </form>
  );
}
