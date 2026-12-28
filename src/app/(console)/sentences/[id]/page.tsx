import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import {
  getSentence,
  getSentenceVersions,
  getSentenceApprovals,
} from "@/services/sentences";
import { sentenceTransitionAction } from "@/app/actions/sentences";
import { PageHeader, StatusBadge, Breadcrumb, Flash } from "@/components/console";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SentenceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const actor = await requireActor();
  const sentence = await getSentence(actor.tenantId, id);
  if (!sentence) notFound();
  const [versions, approvals] = await Promise.all([
    getSentenceVersions(actor.tenantId, id),
    getSentenceApprovals(actor.tenantId, id),
  ]);

  return (
    <div className="mx-auto max-w-5xl">
      <Breadcrumb items={[{ label: "Sentences", href: "/sentences" }, { label: sentence.reference }]} />
      <PageHeader
        title={sentence.title}
        description={`${sentence.reference} · v${sentence.currentVersion} · owner ${sentence.ownerMemberId ?? "—"}`}
      >
        <StatusBadge status={sentence.status} />
      </PageHeader>
      <Flash msg={sp.msg} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Statement</CardTitle>
            <CardDescription>
              Scope: {sentence.scope.domains.join(", ")} · environment {sentence.scope.environment}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="rounded-md bg-[var(--color-muted)] p-3 leading-relaxed">{sentence.statement}</p>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Permitted tools: {sentence.permittedTools.length > 0 ? sentence.permittedTools.join(", ") : "none"}
            </p>
            <p className="break-all text-xs text-[var(--color-muted-foreground)]">
              Approved hash: <code>{sentence.approvedHash ?? "not approved"}</code>
            </p>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Expires: {sentence.expiresAt ? formatDate(sentence.expiresAt) : "never"}
            </p>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Actions</CardTitle>
            <CardDescription>Every action is audited into the hash chain.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {sentence.status === "draft" && (
              <form action={sentenceTransitionAction}>
                <input type="hidden" name="id" value={sentence.id} />
                <input type="hidden" name="action" value="submit" />
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Submit for approval
                </button>
              </form>
            )}
            {sentence.status === "pending_approval" && (
              <div className="space-y-2">
                <form action={sentenceTransitionAction} className="space-y-2">
                  <input type="hidden" name="id" value={sentence.id} />
                  <input type="hidden" name="action" value="approve" />
                  <input name="rationale" placeholder="Approval rationale" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="w-full rounded-md bg-[var(--color-success)] px-3 py-2 text-sm font-medium text-white hover:opacity-90">
                    Approve
                  </button>
                </form>
                <form action={sentenceTransitionAction} className="space-y-2">
                  <input type="hidden" name="id" value={sentence.id} />
                  <input type="hidden" name="action" value="reject" />
                  <input name="rationale" placeholder="Rejection reason" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="w-full rounded-md bg-[var(--color-destructive)] px-3 py-2 text-sm font-medium text-[var(--color-destructive-foreground)] hover:opacity-90">
                    Reject
                  </button>
                </form>
              </div>
            )}
            {sentence.status === "approved" && (
              <div className="space-y-2">
                <form action={sentenceTransitionAction} className="flex gap-2">
                  <input type="hidden" name="id" value={sentence.id} />
                  <input type="hidden" name="action" value="renew" />
                  <input type="date" name="expiresAt" required className="flex-1 rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="rounded-md border border-[var(--color-border)] px-3 py-2 hover:bg-[var(--color-muted)]">
                    Renew
                  </button>
                </form>
                <form action={sentenceTransitionAction} className="space-y-2">
                  <input type="hidden" name="id" value={sentence.id} />
                  <input type="hidden" name="action" value="revise" />
                  <textarea name="statement" rows={3} defaultValue={sentence.statement} className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <input name="title" defaultValue={sentence.title} className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <input name="domains" defaultValue={sentence.scope.domains.join(",")} className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <input name="permittedTools" defaultValue={sentence.permittedTools.join(",")} placeholder="permitted tools" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <input name="changeNote" placeholder="Change note" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                    Revise (new version — re-approval required)
                  </button>
                </form>
                <form action={sentenceTransitionAction}>
                  <input type="hidden" name="id" value={sentence.id} />
                  <input type="hidden" name="action" value="revoke" />
                  <input name="reason" placeholder="Revocation reason" className="mb-2 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="w-full rounded-md bg-[var(--color-destructive)] px-3 py-2 text-sm font-medium text-[var(--color-destructive-foreground)] hover:opacity-90">
                    Revoke
                  </button>
                </form>
              </div>
            )}
            {sentence.status === "rejected" && (
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {sentence.rejectionReason} — revise and resubmit.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="pb-2">
          <CardTitle>Version history</CardTitle>
          <CardDescription>Content hash = SHA-256 over canonical JSON of the version content.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>v</TableHead>
                <TableHead>Content hash</TableHead>
                <TableHead>Change note</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-mono text-xs">{v.version}</TableCell>
                  <TableCell className="font-mono text-xs">{v.contentHash.slice(0, 16)}…</TableCell>
                  <TableCell className="text-xs">{v.changeNote}</TableCell>
                  <TableCell className="text-xs">{formatDate(v.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mb-8 mt-4">
        <CardHeader className="pb-2">
          <CardTitle>Approval record</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {approvals.length === 0 ? (
            <p className="px-5 pb-4 text-sm text-[var(--color-muted-foreground)]">No decisions recorded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Decision</TableHead>
                  <TableHead>Rationale</TableHead>
                  <TableHead>Decided</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {approvals.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <StatusBadge status={a.decision} />
                    </TableCell>
                    <TableCell className="text-xs">{a.rationale}</TableCell>
                    <TableCell className="text-xs">{formatDate(a.decidedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
