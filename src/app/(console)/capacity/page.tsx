import { requireActor } from "@/lib/auth";
import { capacitySnapshot, reviewLedgerRecent, spendSummary } from "@/services/capacity";
import { recordCostAction } from "@/app/actions/operations";
import { PageHeader, StatusBadge, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMicros } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function CapacityPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [capacity, spend, ledger] = await Promise.all([
    capacitySnapshot(actor.tenantId),
    spendSummary(actor.tenantId),
    reviewLedgerRecent(actor.tenantId, 20),
  ]);

  const spentPct = capacity.budgetUnits > 0 ? Math.min(100, Math.round((capacity.spentUnits / capacity.budgetUnits) * 100)) : 0;
  const spendPct = spend.dayCeilingMicros > 0 ? Math.min(100, Math.round((spend.dayMicros / spend.dayCeilingMicros) * 100)) : 0;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Capacity & spend"
        description="Human review attention and AI money are finite budgets with warnings and hard ceilings."
      />
      <Flash msg={sp.msg} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Review units today</CardTitle>
            <CardDescription>{capacity.status.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <StatusBadge status={capacity.status.status} />
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-muted)]">
              <div className="h-full rounded-full bg-[var(--color-primary)]" style={{ width: `${spentPct}%` }} />
            </div>
            <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">
              {capacity.spentUnits}/{capacity.budgetUnits} units · warn at {capacity.warnThreshold}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Spend today</CardTitle>
            <CardDescription>{spend.dayStatus.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <StatusBadge status={spend.dayStatus.status} />
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-muted)]">
              <div className="h-full rounded-full bg-[var(--color-success)]" style={{ width: `${spendPct}%` }} />
            </div>
            <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">
              {formatMicros(spend.dayMicros)} of {formatMicros(spend.dayCeilingMicros)} ceiling · month to date{" "}
              {formatMicros(spend.monthMicros)}
            </p>
            <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">
              By provider:{" "}
              {spend.byProvider.length === 0
                ? "no entries"
                : spend.byProvider.map((p) => `${p.provider} ${formatMicros(p.micros)}`).join(" · ")}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Review ledger</CardTitle>
            <CardDescription>Append-only record of every governance activity that consumed attention.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead>Activity</TableHead>
                  <TableHead>Units</TableHead>
                  <TableHead>Reference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-sm text-[var(--color-muted-foreground)]">
                      No activity charged yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  ledger.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs">{l.day}</TableCell>
                      <TableCell className="text-xs">{l.activityType}</TableCell>
                      <TableCell className="font-mono text-xs">{l.units}</TableCell>
                      <TableCell className="text-xs">
                        {l.referenceType} {l.referenceId.slice(0, 8)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Record a cost entry</CardTitle>
            <CardDescription>Fixed-precision: amounts are stored as integer micros (never floats).</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={recordCostAction} className="space-y-3 text-sm">
              <input name="provider" required placeholder="provider (e.g. openai)" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <input name="model" placeholder="model (e.g. gpt-5.1)" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <div className="flex gap-2">
                <input name="costAmount" type="number" step="0.01" min="0" required placeholder="amount e.g. 1.25" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <input name="currency" defaultValue="USD" maxLength={3} className="w-20 rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              </div>
              <input name="note" placeholder="note" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                Record cost
              </button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
