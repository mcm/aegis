"use client";

import { Button } from "@/components/ui/button";

interface Props {
  clientId: string;
  deleteAction: (formData: FormData) => Promise<void>;
}

export function DeleteApplicationButton({ clientId, deleteAction }: Props) {
  return (
    <form
      action={deleteAction}
      onSubmit={(e) => {
        if (!confirm("Are you sure you want to delete this application? This cannot be undone.")) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={clientId} />
      <Button type="submit" variant="destructive" size="sm">Delete Application</Button>
    </form>
  );
}
