"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type SafeKey = {
  id: string;
  keyId: string;
  algorithm: string;
  status: "active" | "retired";
  createdAt: string;
};

export function SigningKeysClient({ initialKeys }: { initialKeys: SafeKey[] }) {
  const router = useRouter();
  const [keys, setKeys] = useState(initialKeys);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function handleGenerate() {
    setError(null);
    const res = await fetch("/api/admin/signing-keys", { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError((data as { error?: string }).error ?? "Failed to generate key");
      return;
    }
    const data = await res.json();
    setKeys((prev) => [data.key, ...prev]);
    startTransition(() => router.refresh());
  }

  async function handleRetire(id: string, keyId: string) {
    if (!confirm(`Retire key "${keyId}"? Existing tokens remain valid but no new tokens will be signed with this key.`)) return;
    setError(null);
    const res = await fetch(`/api/admin/signing-keys/${id}/retire`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError((data as { error?: string }).error ?? "Failed to retire key");
      return;
    }
    setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, status: "retired" as const } : k)));
    startTransition(() => router.refresh());
  }

  const activeCount = keys.filter((k) => k.status === "active").length;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm text-muted-foreground">{activeCount} active key{activeCount !== 1 ? "s" : ""}</span>
        <Button onClick={handleGenerate} disabled={isPending}>
          {isPending ? "Generating..." : "Generate New Key"}
        </Button>
      </div>
      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key ID</TableHead>
              <TableHead>Algorithm</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-6">No signing keys found.</TableCell>
              </TableRow>
            ) : (
              keys.map((key) => (
                <TableRow key={key.id}>
                  <TableCell className="font-mono text-sm">{key.keyId}</TableCell>
                  <TableCell>{key.algorithm}</TableCell>
                  <TableCell>
                    <Badge variant={key.status === "active" ? "success" : "secondary"}>{key.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{new Date(key.createdAt).toLocaleDateString()}</TableCell>
                  <TableCell>
                    {key.status === "active" && activeCount > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleRetire(key.id, key.keyId)}
                        disabled={isPending}
                      >
                        Retire
                      </Button>
                    ) : key.status === "active" ? (
                      <span className="text-sm text-muted-foreground">Last active key</span>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
