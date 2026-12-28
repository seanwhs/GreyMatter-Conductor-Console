import { requireActor } from "@/lib/auth";
import { searchAuditEvents, verifyTenantAuditChain } from "@/services/audit";
import { PageHeader, StatusBadge, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; eventType?: string; msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [events, verification] = await Promise.all([
    searchAuditEvents({ tenantId: actor.tenantId, search: sp.q, eventType: sp.eventType, limit: 100 }),
    verifyTenantAuditChain(actor.tenantId),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Audit & evidence"
        description="Append-only hash chain of every governance mutation. Tamper-evident by construction."
      >
        <a
          href="/api/exports/audit?download=true"
          className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-muted)]"
        >
          Export JSON bundle
        </a>
        <a
          href="/api/exports/bundle.zip"
          className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-primary-foreground)] hover:opacity-90"
        >
          Export ZIP bundle
        </a>
      </PageHeader>
      <Flash msg={sp.msg} />

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle>Chain integrity</CardTitle>
          <CardDescription>
            Every event commits to its predecessor&apos;s hash. Verification recomputes all {verification.events} entries.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-3">
          <StatusBadge status={verification.valid ? "ok" : "fail"} />
          <p className="text-sm">
            {verification.valid
              ? "Chain intact — no gaps, no tampering detected."
              : `BROKEN at seq ${verification.brokenAtSeq}: ${verification.reason}`}
          </p>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardContent className="pt-4">
          <form method="get" className="flex gap-2">
            <input
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Search event type, summary or resource id…"
              className="flex-1 rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2 text-sm"
            />
            <button className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
              Search
            </button>
          </form>
        </CardContent>
      </Card>

      <Card className="mb-8">
        <CardContent className="px-0 pb-0 pt-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Seq</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Summary</TableHead>
                <TableHead>Entry hash</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-sm text-[var(--color-muted-foreground)]">
                    No events match.
                  </TableCell>
                </TableRow>
              ) : (
                events.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-xs">{e.seq}</TableCell>
                    <TableCell className="font-mono text-xs">{e.eventType}</TableCell>
                    <TableCell className="text-xs">
                      {e.actorType} · {e.actorId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="max-w-[260px] truncate text-xs">{e.summary}</TableCell>
                    <TableCell className="font-mono text-xs">{e.entryHash.slice(0, 12)}…</TableCell>
                    <TableCell className="text-xs">{formatDate(e.createdAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
