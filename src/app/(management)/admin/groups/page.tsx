import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { listGroups, getGroupMembers } from "@/lib/db/groups";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function mfaBadgeVariant(policy: string): "destructive" | "secondary" | string {
  if (policy === "required") return "destructive";
  if (policy === "optional") return "secondary";
  return "secondary";
}

export default async function AdminGroupsPage() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const groups = await listGroups();

  const groupsWithCounts = await Promise.all(
    groups.map(async (group) => {
      const members = await getGroupMembers(group.id);
      return { ...group, memberCount: members.length };
    })
  );

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">Groups</h1>
        <Button asChild><a href="/admin/groups/create">Create Group</a></Button>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>MFA Policy</TableHead>
              <TableHead>Members</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groupsWithCounts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-6">No groups found.</TableCell>
              </TableRow>
            ) : (
              groupsWithCounts.map((group) => (
                <TableRow key={group.id}>
                  <TableCell className="font-medium">{group.name}</TableCell>
                  <TableCell className="text-muted-foreground">{group.description ?? "—"}</TableCell>
                  <TableCell>
                    {group.mfaPolicy === "optional" ? (
                      <Badge className="bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200">{group.mfaPolicy}</Badge>
                    ) : (
                      <Badge variant={mfaBadgeVariant(group.mfaPolicy) as "destructive" | "secondary"}>{group.mfaPolicy}</Badge>
                    )}
                  </TableCell>
                  <TableCell>{group.memberCount}</TableCell>
                  <TableCell>
                    <Button variant="link" asChild size="sm"><a href={`/admin/groups/${group.id}`}>Edit</a></Button>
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
