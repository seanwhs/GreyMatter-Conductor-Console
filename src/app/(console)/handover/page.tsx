import { requireActor } from "@/lib/auth";
import { computeReadiness, listHandovers, listRunbooks, getRunbook } from "@/services/handover";
import {
  rehearseRunbookAction,
  publishRunbookAction,
  startHandoverAction,
  completeHandoverAction,
  markSettingsDocumentedAction,
  createRunbookAction,
} from "@/app/actions/operations";
import { PageHeader, StatusBadge, EmptyState, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function HandoverPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [runbooks, handovers, readiness] = await Promise.all([
    listRunbooks(actor.tenantId),
    listHandovers(actor.tenantId),
    computeReadiness(actor.tenantId),
  ]);

  const detailed = await Promise.all(
    runbooks.map(async (rb) => ({ rb, detail: await getRunbook(actor.tenantId, rb.id) })),
  );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Handover & continuity"
        description="Runbooks, rehearsals, and handover readiness. Readiness is computed from evidence, never claimed."
      />
      <Flash msg={sp.msg} />

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle>
            Handover readiness — {readiness.readiness.satisfiedCount}/{readiness.readiness.totalCount} criteria satisfied
          </CardTitle>
          <CardDescription>
            {readiness.readiness.ready
              ? "READY — operational continuity is demonstrated."
              : "Not ready yet — fix the unmet criteria below."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {readiness.readiness.criteria.map((c) => (
            <div key={c.key} className="flex items-start justify-between gap-3 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm">
              <div>
                <p className="font-medium">{c.label}</p>
                <p className="text-xs text-[var(--color-muted-foreground)]">{c.detail}</p>
              </div>
              <StatusBadge status={c.satisfied ? "ok" : "fail"} />
            </div>
          ))}
          <form action={markSettingsDocumentedAction} className="pt-1">
            <button className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-xs hover:bg-[var(--color-muted)]">
              Mark settings as documented
            </button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {detailed.length === 0 ? (
            <EmptyState title="No runbooks yet" hint="Write the first operating procedure on the right." />
          ) : (
            detailed.map(({ rb, detail }) => (
              <Card key={rb.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle>
                      {rb.reference} — {rb.title}
                    </CardTitle>
                    <StatusBadge status={rb.status} />
                  </div>
                  <CardDescription>
                    {detail?.checklist.length ?? 0} checklist items · last rehearsed{" "}
                    {rb.lastRehearsedAt ? formatDate(rb.lastRehearsedAt) : "never"} · {detail?.rehearsals.length ?? 0} rehearsal(s)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="space-y-1.5">
                    {(detail?.checklist ?? []).map((item, i) => (
                      <div key={i} className="rounded border border-[var(--color-border)] px-3 py-1.5 text-xs">
                        {item.item}
                      </div>
                    ))}
                    {(detail?.checklist ?? []).length === 0 && (
                      <p className="text-xs text-[var(--color-muted-foreground)]">
                        No checklist lines. Add `- [ ] item` lines to the markdown.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rb.status !== "published" && (
                      <form action={publishRunbookAction}>
                        <input type="hidden" name="runbookId" value={rb.id} />
                        <button className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-primary-foreground)]">
                          Publish
                        </button>
                      </form>
                    )}
                    {rb.status === "published" && (detail?.checklist.length ?? 0) > 0 && (
                      <form action={rehearseRunbookAction} className="w-full space-y-1.5">
                        <input type="hidden" name="runbookId" value={rb.id} />
                        {detail!.checklist.map((item, i) => (
                          <label key={i} className="flex items-center gap-2 text-xs">
                            <input type="hidden" name={`item_${i}`} value={item.item} />
                            <input type="checkbox" name={`done_${i}`} /> {item.item}
                          </label>
                        ))}
                        <textarea name="notes" rows={2} placeholder="Rehearsal notes / evidence…" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2 text-xs" />
                        <button className="rounded-md bg-[var(--color-warning)] px-3 py-1.5 text-xs font-medium">
                          Record rehearsal
                        </button>
                      </form>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Handover records</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {handovers.length === 0 ? (
                <p className="text-sm text-[var(--color-muted-foreground)]">No handovers started.</p>
              ) : (
                handovers.map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm">
                    <span>
                      {h.reference} → {h.recipientName}
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={h.status} />
                      {h.status !== "completed" && (
                        <form action={completeHandoverAction}>
                          <input type="hidden" name="handoverId" value={h.id} />
                          <button className="rounded-md bg-[var(--color-success)] px-2.5 py-1 text-xs font-medium text-white">
                            Complete
                          </button>
                        </form>
                      )}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>New runbook</CardTitle>
              <CardDescription>Markdown with `- [ ]` checklist lines becomes a reheasurable checklist.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={createRunbookAction} className="space-y-3 text-sm">
                <input name="title" required placeholder="Title" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <input name="description" placeholder="When to use this" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <textarea
                  name="contentMd"
                  required
                  rows={8}
                  placeholder={"# Recovery procedure\n\nSteps:\n- [ ] verify breaker state\n- [ ] reset breaker\n- [ ] requeue dead letters"}
                  className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2 font-mono text-xs"
                />
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Draft runbook
                </button>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Start a handover</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={startHandoverAction} className="space-y-3 text-sm">
                <input name="recipientName" required placeholder="Recipient name" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <input name="recipientContact" placeholder="Contact (optional)" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Start handover
                </button>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  Completion is blocked until every readiness criterion is satisfied.
                </p>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
