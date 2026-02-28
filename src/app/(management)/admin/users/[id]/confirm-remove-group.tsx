"use client";

import { Badge } from "@/components/ui/badge";

interface ConfirmRemoveFromGroupProps {
  userId: string;
  groupId: string;
  groupName: string;
  action: (formData: FormData) => Promise<void>;
}

export function ConfirmRemoveFromGroup({ userId, groupId, groupName, action }: ConfirmRemoveFromGroupProps) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Remove from group "${groupName}"?`)) e.preventDefault();
      }}
      className="inline-flex"
    >
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="groupId" value={groupId} />
      <Badge variant="outline" className="gap-1 pr-1">
        {groupName}
        <button type="submit" className="ml-1 cursor-pointer text-muted-foreground hover:text-foreground leading-none">
          &times;
        </button>
      </Badge>
    </form>
  );
}
