import { requireActor } from "@/lib/auth";
import { breakerStates, shutterStates, listDeadLetters, listTickets, queueStats, getTicketAttempts } from "@/services/queue";
import { PageHeader, StatusBadge, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import {
  createTicketAction,
  recoverDeadLetterAction,
  resetBreakerAction,
  shutterAction,
  tickQueueAction,
} from "@/app/actions/queue";

export const dynamic = "force-dynamic";

const TYPES = ["customer_request", "fulfillment", "refund", "escalation", "content_delivery", "custom"] as const;

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [tickets, deadLetters, breakers, shutters, stats] = await Promise.all([
    listTickets(actor.tenantId),
    listDeadLetters(actor.tenantId, true),
    breakerStates(actor.tenantId),
    shutterStates(actor.tenantId),
    queueStats(actor.tenantId),
  ]);

  const attemptsByFirst = tickets.length > 0 ? await getTicketAttempts(actor.tenantId, tickets[0].id) : [];
  const statsMap = stats as unknown as Record<string, number>;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Ticket queue"
        description="Durable customer commitments with retries, dead letters, circuit breakers and per-type shutters."
      >
        <form action={tickQueueAction}>
          <label className="mr-2 inline-flex items-center gap-1 text-xs text-[var(--color-muted-foreground)]">
            <input type="checkbox" name="simulate" /> drill (fail)
          </label>
          <button className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
            Run worker tick
          </button>
        </form>
      </PageHeader>
      <Flash msg={sp.msg} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(["pending", "in_progress", "succeeded", "failed", "dead_letter"] as const).map((k) => (
          <Card key={k}>
            <CardContent className="p-4">
              <StatusBadge status={k} />
              <p className="mt-2 text-2xl font-semibold">
                {statsMap[k === "in_progress" ? "inProgress" : k] ?? 0}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="tickets" className="mt-6">
        <TabsList>
          <TabsTrigger value="tickets">Tickets</TabsTrigger>
          <TabsTrigger value="dead">Dead letters ({deadLetters.filter((d) => !d.deadLetter.recoveredAt).length})</TabsTrigger>
          <TabsTrigger value="control">Breakers & shutters</TabsTrigger>
          <TabsTrigger value="create">Create ticket</TabsTrigger>
        </TabsList>

        <TabsContent value="tickets">
          <Card>
            <CardContent className="px-0 pb-0 pt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ref</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Retries</TableHead>
                    <TableHead>Next attempt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tickets.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-sm text-[var(--color-muted-foreground)]">
                        No tickets yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    tickets.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-mono text-xs">{t.reference}</TableCell>
                        <TableCell className="text-xs">{t.type}</TableCell>
                        <TableCell className="max-w-[240px] truncate text-sm">{t.title}</TableCell>
                        <TableCell>
                          <StatusBadge status={t.status} />
                        </TableCell>
                        <TableCell className="text-xs">
                          {t.retryCount}/{t.maxRetries}
                        </TableCell>
                        <TableCell className="text-xs">
                          {t.status === "failed" ? formatDate(t.nextAttemptAt) : "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {attemptsByFirst.length > 0 && (
            <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">
              Latest ticket has {attemptsByFirst.length} recorded attempt(s). Attempts appear in the audit trail too.
            </p>
          )}
        </TabsContent>

        <TabsContent value="dead">
          <Card>
            <CardContent className="px-0 pb-0 pt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ticket</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Failed</TableHead>
                    <TableHead>Recovered</TableHead>
                    <TableHead>Recover</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deadLetters.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-sm text-[var(--color-muted-foreground)]">
                        Dead letter is empty — the queue is healthy.
                      </TableCell>
                    </TableRow>
                  ) : (
                    deadLetters.map(({ deadLetter, ticket }) => (
                      <TableRow key={deadLetter.id}>
                        <TableCell className="font-mono text-xs">
                          {ticket.reference} <span className="text-[var(--color-muted-foreground)]">{ticket.title}</span>
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate text-xs">{deadLetter.reason}</TableCell>
                        <TableCell className="text-xs">{formatDate(deadLetter.failedAt)}</TableCell>
                        <TableCell className="text-xs">{deadLetter.recoveredAt ? formatDate(deadLetter.recoveredAt) : "—"}</TableCell>
                        <TableCell>
                          {!deadLetter.recoveredAt && (
                            <form action={recoverDeadLetterAction} className="flex items-center gap-1">
                              <input type="hidden" name="deadLetterId" value={deadLetter.id} />
                              <input name="note" placeholder="note" className="w-28 rounded border border-[var(--color-input)] bg-transparent px-2 py-1 text-xs" />
                              <button className="rounded bg-[var(--color-warning)] px-2 py-1 text-xs font-medium">Requeue</button>
                            </form>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="control">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Circuit breakers</CardTitle>
                <CardDescription>Auto-trip after consecutive failures; manual reset to closed.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {breakers.length === 0 ? (
                  <p className="text-sm text-[var(--color-muted-foreground)]">No breaker state yet.</p>
                ) : (
                  breakers.map((b) => (
                    <div key={b.id} className="flex items-center justify-between rounded-md border border-[var(--color-border)] px-3 py-2 text-sm">
                      <span>
                        {b.ticketType} · failures {b.failureCount}/{b.threshold}
                      </span>
                      <span className="flex items-center gap-2">
                        <StatusBadge status={b.state} />
                        {b.state !== "closed" && (
                          <form action={resetBreakerAction}>
                            <input type="hidden" name="ticketType" value={b.ticketType} />
                            <button className="rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-muted)]">
                              Reset
                            </button>
                          </form>
                        )}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Shutters</CardTitle>
                <CardDescription>Manual per-type kill switch. Engaged shutters block all claims.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  {shutters.filter((s) => s.active).length === 0 ? (
                    <p className="text-sm text-[var(--color-muted-foreground)]">No shutters engaged.</p>
                  ) : (
                    shutters
                      .filter((s) => s.active)
                      .map((s) => (
                        <div key={s.id} className="flex items-center justify-between rounded-md border border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/5 px-3 py-2 text-sm">
                          <span>
                            <Badge variant="destructive">ENGAGED</Badge> {s.ticketType}
                            {s.reason ? ` — ${s.reason}` : ""}
                          </span>
                          <form action={shutterAction}>
                            <input type="hidden" name="ticketType" value={s.ticketType} />
                            <input type="hidden" name="engaged" value="false" />
                            <button className="rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-muted)]">
                              Release
                            </button>
                          </form>
                        </div>
                      ))
                  )}
                </div>
                <form action={shutterAction} className="flex flex-wrap items-center gap-2 text-sm">
                  <select name="ticketType" className="rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-2 py-1.5">
                    {TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input type="hidden" name="engaged" value="true" />
                  <input name="reason" placeholder="reason" className="w-40 rounded-md border border-[var(--color-input)] bg-transparent px-2 py-1.5" />
                  <button className="rounded-md bg-[var(--color-destructive)] px-3 py-1.5 text-xs font-medium text-[var(--color-destructive-foreground)]">
                    Engage shutter
                  </button>
                </form>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="create">
          <Card className="max-w-lg">
            <CardHeader className="pb-2">
              <CardTitle>New ticket</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={createTicketAction} className="space-y-3 text-sm">
                <select name="type" className="w-full rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-3 py-2">
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input name="title" required placeholder="What was promised?" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <textarea name="description" rows={3} placeholder="Details…" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <div className="flex gap-3">
                  <label className="flex-1 text-xs text-[var(--color-muted-foreground)]">
                    Priority (1 = highest)
                    <input name="priority" type="number" min="1" max="9" defaultValue="5" className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  </label>
                  <label className="flex-1 text-xs text-[var(--color-muted-foreground)]">
                    Max retries
                    <input name="maxRetries" type="number" min="0" max="10" defaultValue="3" className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  </label>
                </div>
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Create ticket
                </button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
