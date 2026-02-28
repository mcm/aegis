import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { listUsers } from "@/lib/db/users";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface SearchParams {
  search?: string;
  status?: string;
  page?: string;
}

function statusVariant(status: string): "success" | "destructive" | "secondary" {
  if (status === "active") return "success";
  if (status === "disabled") return "destructive";
  return "secondary";
}

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const params = await searchParams;
  const search = params.search ?? "";
  const status = (params.status ?? "") as "active" | "disabled" | "locked" | "";
  const page = Math.max(1, parseInt(params.page ?? "1", 10));
  const pageSize = 25;

  const { users, total } = await listUsers({
    search: search || undefined,
    status: status || undefined,
    page,
    pageSize,
  });

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">Users</h1>
        <Button asChild><a href="/admin/users/create">Create User</a></Button>
      </div>

      <form method="GET" className="flex flex-wrap gap-3 mb-6">
        <Input
          name="search"
          defaultValue={search}
          placeholder="Search by email or name..."
          className="min-w-[250px]"
        />
        <select
          name="status"
          defaultValue={status}
          className="px-3 py-2 border border-input rounded-md bg-background text-sm"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="disabled">Disabled</option>
          <option value="locked">Locked</option>
        </select>
        <Button type="submit" variant="secondary">Search</Button>
        {(search || status) && (
          <Button variant="outline" asChild><a href="/admin/users">Clear</a></Button>
        )}
      </form>

      <p className="text-sm text-muted-foreground mb-3">
        {total} user{total !== 1 ? "s" : ""} found
      </p>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Display Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-6">No users found.</TableCell>
              </TableRow>
            ) : (
              users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>{user.displayName ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(user.status)}>{user.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {new Date(user.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <Button variant="link" asChild size="sm"><a href={`/admin/users/${user.id}`}>Edit</a></Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          {page > 1 && (
            <Button variant="outline" size="sm" asChild>
              <a href={`?search=${search}&status=${status}&page=${page - 1}`}>Previous</a>
            </Button>
          )}
          <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
          {page < totalPages && (
            <Button variant="outline" size="sm" asChild>
              <a href={`?search=${search}&status=${status}&page=${page + 1}`}>Next</a>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
