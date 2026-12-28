import { requireActor } from "@/lib/auth";
import { listGates, listGateRuns } from "@/services/gates";
import { PageHeader, StatusBadge, EmptyState, Flash } from "@/components/console";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import { createGateAction, runGateAction } from "@/app/actions/gates";

export const dynamic = "force-dynamic";

const CHECK_TYPES = [
  "tests_pass",
  "build_succeeds",
  "audit_chain_intact",
  "budget_within_ceiling",
  "review_capacity_available",
  "knowledge_current",
] as const;

export default async function GatesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [gates, runs] = await Promise.all([listGates(actor.tenantId), listGateRuns(actor.tenantId)]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Release gates"
        description="Deterministic, evidence-driven evaluation. Same evidence in, same verdict out — every time."
      />
      <Flash msg={sp.msg} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Gates ({gates.length})</CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {gates.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No gates defined" hint="Define a gate with the standard six checks on the right." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ref</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Checks</TableHead>
                      <TableHead>Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {gates.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell className="font-mono text-xs">{g.reference}</TableCell>
                        <TableCell className="font-medium">{g.name}</TableCell>
                        <TableCell className="text-xs">{g.checks.length}</TableCell>
                        <TableCell className="text-xs">{formatDate(g.createdAt).slice(0, 10)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Recent runs ({runs.length})</CardTitle>
              <CardDescription>Warn verdicts can be overridden with a rationale; fail verdicts never.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {runs.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No gate runs yet" hint="Evaluate a gate once it exists." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Run</TableHead>
                      <TableHead>Verdict</TableHead>
                      <TableHead>Summary</TableHead>
                      <TableHead>When</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.slice(0, 15).map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono text-xs">{r.reference}</TableCell>
                        <TableCell>
                          <StatusBadge status={r.status} />
                        </TableCell>
                        <TableCell className="max-w-[280px] truncate text-xs">{r.summary}</TableCell>
                        <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Define a gate</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={createGateAction} className="space-y-3 text-sm">
                <input name="name" required placeholder="Gate name, e.g. Release v1.2" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <input name="description" placeholder="Description" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <fieldset className="space-y-1.5 rounded-md border border-[var(--color-border)] p-3">
                  <legend className="px-1 text-xs text-[var(--color-muted-foreground)]">Checks</legend>
                  {CHECK_TYPES.map((t) => (
                    <label key={t} className="flex items-center gap-2 text-xs">
                      <input type="checkbox" name={`check_${t}`} defaultChecked />
                      {t.replace(/_/g, " ")}
                    </label>
                  ))}
                </fieldset>
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Create gate
                </button>
              </form>
            </CardContent>
          </Card>

          {gates.length > 0 && (
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>Evaluate a gate</CardTitle>
                <CardDescription>Test/build evidence is entered by you; live evidence (audit, capacity, spend, knowledge) is collected from the system.</CardDescription>
              </CardHeader>
              <CardContent>
                <form action={runGateAction} className="space-y-3 text-sm">
                  <select name="gateId" className="w-full rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-3 py-2">
                    {gates.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.reference} — {g.name}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="testsPassed" defaultChecked /> all tests passed
                  </label>
                  <input name="testsTotal" type="number" min="0" defaultValue="122" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" placeholder="test count" />
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="buildOk" defaultChecked /> production build succeeded
                  </label>
                  <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                    Run evaluation
                  </button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
