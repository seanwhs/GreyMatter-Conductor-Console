import Link from "next/link";
import { requireActor } from "@/lib/auth";
import { overviewSnapshot } from "@/services/overview";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, PageHeader } from "@/components/console";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMicros } from "@/lib/utils";

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/sentences", label: "Sentences", desc: "Own the Sentence" },
  { href: "/gates", label: "Gates", desc: "Conduct the Vibe" },
  { href: "/queue", label: "Queue", desc: "Remember the Queue" },
  { href: "/memory", label: "Memory", desc: "Cage the Memory" },
  { href: "/capacity", label: "Capacity & Spend", desc: "Release the Boy" },
  { href: "/handover", label: "Handover", desc: "Teach One Person" },
  { href: "/reserved", label: "Reserved Actions", desc: "send · delete · pay" },
  { href: "/audit", label: "Audit & Evidence", desc: "hash chain" },
  { href: "/settings", label: "Settings", desc: "operating parameters" },
];

export default async function OverviewPage() {
  const actor = await requireActor();
  const snap = await overviewSnapshot(actor.tenantId);

  return (
    <main className="mx-auto max-w-6xl">
      <PageHeader
        title={`Good session, ${actor.displayName}`}
        description={`${actor.tenantName} · role: ${actor.role} — every module of the company in one view.`}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sentences approved</CardDescription>
            <CardTitle className="text-2xl">{snap.counts.sentencesApproved}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--color-muted-foreground)]">
            {snap.counts.sentencesPending} awaiting approval
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Review units today</CardDescription>
            <CardTitle className="text-2xl">
              {snap.capacity.spentUnits}
              <span className="text-sm font-normal text-[var(--color-muted-foreground)]">
                /{snap.capacity.budgetUnits}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <StatusBadge status={snap.capacity.status.status} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Spend today</CardDescription>
            <CardTitle className="text-2xl">{formatMicros(snap.spend.dayMicros)}</CardTitle>
          </CardHeader>
          <CardContent>
            <StatusBadge status={snap.spend.dayStatus.status} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Queue</CardDescription>
            <CardTitle className="text-2xl">{snap.queue.pending + snap.queue.inProgress}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--color-muted-foreground)]">
            {snap.queue.succeeded} succeeded · {snap.queue.dead} dead-lettered
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Modules</CardTitle>
            <CardDescription>The Six Practices and the operations around them.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between rounded-md border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-muted)]"
              >
                <span className="font-medium">{item.label}</span>
                <span className="text-xs text-[var(--color-muted-foreground)]">{item.desc}</span>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent audit events</CardTitle>
            <CardDescription>
              Append-only hash chain — {snap.audit.total} events (human {snap.audit.human}, agent{" "}
              {snap.audit.agent}, system {snap.audit.system}).
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snap.recentEvents.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-sm text-[var(--color-muted-foreground)]">
                      No events yet — start by creating a sentence.
                    </TableCell>
                  </TableRow>
                ) : (
                  snap.recentEvents.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs">{e.eventType}</TableCell>
                      <TableCell className="text-xs">{e.summary}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
