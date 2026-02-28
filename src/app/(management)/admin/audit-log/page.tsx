import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getAuditEvents } from "@/lib/db/audit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface SearchParams {
  eventType?: string;
  outcome?: string;
  from?: string;
  to?: string;
  search?: string;
  page?: string;
}

export default async function AdminAuditLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get("aegis_session")?.value;
  if (!sessionId) redirect("/login");
  const session = await getSession(sessionId);
  if (!session?.groups?.includes("admin")) {
    return <div className="p-6">Forbidden — admin access required.</div>;
  }

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page ?? "1", 10));
  const pageSize = 25;

  const filters = {
    eventType: params.eventType || undefined,
    outcome: (params.outcome || undefined) as "success" | "failure" | undefined,
    from: params.from ? new Date(params.from) : undefined,
    to: params.to ? new Date(params.to) : undefined,
    search: params.search || undefined,
  };

  const { events, total } = await getAuditEvents(page, pageSize, filters);
  const totalPages = Math.ceil(total / pageSize);

  const buildPageUrl = (p: number) => {
    const sp = new URLSearchParams();
    if (params.eventType) sp.set("eventType", params.eventType);
    if (params.outcome) sp.set("outcome", params.outcome);
    if (params.from) sp.set("from", params.from);
    if (params.to) sp.set("to", params.to);
    if (params.search) sp.set("search", params.search);
    sp.set("page", String(p));
    return `?${sp.toString()}`;
  };

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-6">Audit Log</h1>

      <form method="GET" className="flex flex-wrap gap-3 mb-6 items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="eventType">Event Type</Label>
          <Input
            id="eventType"
            name="eventType"
            defaultValue={params.eventType ?? ""}
            placeholder="e.g. auth.login.success"
            className="min-w-[220px]"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="outcome">Outcome</Label>
          <select
            id="outcome"
            name="outcome"
            defaultValue={params.outcome ?? ""}
            className="px-3 py-2 border border-input rounded-md bg-background text-sm"
          >
            <option value="">All</option>
            <option value="success">Success</option>
            <option value="failure">Failure</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">From</Label>
          <Input id="from" name="from" type="date" defaultValue={params.from ?? ""} className="w-40" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">To</Label>
          <Input id="to" name="to" type="date" defaultValue={params.to ?? ""} className="w-40" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="search">Search</Label>
          <Input
            id="search"
            name="search"
            defaultValue={params.search ?? ""}
            placeholder="IP or event type..."
            className="min-w-[180px]"
          />
        </div>
        <Button type="submit" variant="secondary">Filter</Button>
        <Button variant="outline" asChild><a href="/admin/audit-log">Clear</a></Button>
      </form>

      <p className="text-sm text-muted-foreground mb-3">
        {total} event{total !== 1 ? "s" : ""} found
      </p>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Event Type</TableHead>
              <TableHead>User</TableHead>
              <TableHead>IP Address</TableHead>
              <TableHead>Outcome</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-6">No events found.</TableCell>
              </TableRow>
            ) : (
              events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {new Date(event.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell className="font-mono text-sm">{event.eventType}</TableCell>
                  <TableCell className="text-sm">{event.userEmail ?? "—"}</TableCell>
                  <TableCell className="font-mono text-sm">{event.ipAddress ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={event.outcome === "success" ? "success" : "destructive"}>{event.outcome}</Badge>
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
              <a href={buildPageUrl(page - 1)}>Previous</a>
            </Button>
          )}
          <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
          {page < totalPages && (
            <Button variant="outline" size="sm" asChild>
              <a href={buildPageUrl(page + 1)}>Next</a>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
