import { requireActor } from "@/lib/auth";
import { listReservedActions } from "@/services/reserved";
import { RESERVED_ACTIONS, RESERVED_ACTION_SCOPES } from "@/core/reserved-actions";
import { PageHeader, StatusBadge, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import {
  authorizeReservedActionAction,
  denyReservedActionAction,
  executeReservedActionAction,
  requestReservedActionAction,
} from "@/app/actions/operations";

export const dynamic = "force-dynamic";

export default async function ReservedPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const requests = await listReservedActions(actor.tenantId);
  const pending = requests.filter((r) => r.status === "pending");
  const authorized = requests.filter((r) => r.status === "authorized");

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Human-reserved actions"
        description="send · delete · pay can never be executed by an agent. A human must authorize with an exact typed phrase, then execute."
      />
      <Flash msg={sp.msg} />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Requests ({requests.length})</CardTitle>
            <CardDescription>
              Pending {pending.length} · authorized awaiting execution {authorized.length}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Action</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead>Manage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-sm text-[var(--color-muted-foreground)]">
                      No reserved-action requests.
                    </TableCell>
                  </TableRow>
                ) : (
                  requests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs font-semibold">{r.action}</TableCell>
                      <TableCell className="text-xs">
                        {r.resourceType} {r.resourceId}
                        <div className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                          confirm: {r.requiredConfirmation}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={r.status} />
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          {r.status === "pending" && (
                            <>
                              <form action={authorizeReservedActionAction} className="flex gap-1">
                                <input type="hidden" name="requestId" value={r.id} />
                                <input
                                  name="typedConfirmation"
                                  placeholder="type phrase exactly"
                                  className="w-36 rounded border border-[var(--color-input)] bg-transparent px-2 py-1 text-xs"
                                />
                                <button className="rounded bg-[var(--color-success)] px-2 py-1 text-xs font-medium text-white">
                                  Authorize
                                </button>
                              </form>
                              <form action={denyReservedActionAction}>
                                <input type="hidden" name="requestId" value={r.id} />
                                <button className="rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-muted)]">
                                  Deny
                                </button>
                              </form>
                            </>
                          )}
                          {r.status === "authorized" && (
                            <form action={executeReservedActionAction} className="flex gap-1">
                              <input type="hidden" name="requestId" value={r.id} />
                              <input
                                name="effectSummary"
                                placeholder="effect summary"
                                className="w-36 rounded border border-[var(--color-input)] bg-transparent px-2 py-1 text-xs"
                              />
                              <button className="rounded bg-[var(--color-primary)] px-2 py-1 text-xs font-medium text-[var(--color-primary-foreground)]">
                                Execute
                              </button>
                            </form>
                          )}
                        </div>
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
            <CardTitle>Request a reserved action</CardTitle>
            <CardDescription>
              {RESERVED_ACTIONS.map((a) => `${a}: ${RESERVED_ACTION_SCOPES[a]}`).join(" · ")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={requestReservedActionAction} className="space-y-3 text-sm">
              <select name="action" className="w-full rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-3 py-2">
                {RESERVED_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <input name="resourceType" required placeholder="resource type, e.g. ticket" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <input name="resourceId" required placeholder="resource id / reference" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                Create request
              </button>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                The response shows the exact confirmation phrase. Authorization expires after 24h; requests expire too.
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
