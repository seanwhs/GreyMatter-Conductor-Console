import Link from "next/link";
import { requireActor } from "@/lib/auth";
import { listAnswers, listDocuments } from "@/services/memory";
import { PageHeader, StatusBadge, EmptyState, Flash } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import {
  addDocumentVersionAction,
  askQuestionAction,
  decideDocumentAction,
  registerDocumentAction,
} from "@/app/actions/memory";

export const dynamic = "force-dynamic";

export default async function MemoryPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [docs, answers] = await Promise.all([listDocuments(actor.tenantId), listAnswers(actor.tenantId, 10)]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Memory"
        description="Approved knowledge repository. Answers come only from approved documents and always carry citations; anything else is refused."
      />
      <Flash msg={sp.msg} />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Documents ({docs.length})</CardTitle>
              <CardDescription>register → add content (chunked + hashed) → review → approved → citable</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {docs.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No documents" hint="Register the first knowledge source on the right." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ref</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>v</TableHead>
                      <TableHead>Decide</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {docs.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell className="font-mono text-xs">
                          <Link href={`/memory/${d.id}`} className="hover:underline">
                            {d.reference}
                          </Link>
                        </TableCell>
                        <TableCell className="max-w-[200px] truncate">
                          <Link href={`/memory/${d.id}`} className="hover:underline">
                            {d.title}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={d.status} />
                        </TableCell>
                        <TableCell className="font-mono text-xs">{d.currentVersion}</TableCell>
                        <TableCell>
                          {d.status === "under_review" && (
                            <div className="flex gap-1">
                              <form action={decideDocumentAction}>
                                <input type="hidden" name="documentId" value={d.id} />
                                <input type="hidden" name="decision" value="approved" />
                                <button className="rounded bg-[var(--color-success)] px-2 py-1 text-xs font-medium text-white">
                                  Approve
                                </button>
                              </form>
                              <form action={decideDocumentAction}>
                                <input type="hidden" name="documentId" value={d.id} />
                                <input type="hidden" name="decision" value="rejected" />
                                <button className="rounded bg-[var(--color-destructive)] px-2 py-1 text-xs font-medium text-[var(--color-destructive-foreground)]">
                                  Reject
                                </button>
                              </form>
                            </div>
                          )}
                          {d.status === "approved" && (
                            <form action={decideDocumentAction}>
                              <input type="hidden" name="documentId" value={d.id} />
                              <input type="hidden" name="decision" value="rejected" />
                              <button className="rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-muted)]">
                                Unlist
                              </button>
                            </form>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Recent answers</CardTitle>
              <CardDescription>Supported answers cite chunks (DOC-XXXX#vN#cM); refusals never improvise.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {answers.length === 0 ? (
                <p className="text-sm text-[var(--color-muted-foreground)]">No questions asked yet.</p>
              ) : (
                answers.map((a) => (
                  <div key={a.id} className="rounded-md border border-[var(--color-border)] p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">{a.question}</p>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-xs text-[var(--color-muted-foreground)]">
                      {a.answerText.slice(0, 300)}
                      {a.answerText.length > 300 ? "…" : ""}
                    </p>
                    <p className="mt-1 text-[10px] text-[var(--color-muted-foreground)]">{formatDate(a.createdAt)}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Register document</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={registerDocumentAction} className="space-y-3 text-sm">
                <input name="title" required placeholder="Document title" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Register
                </button>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  Then open the document to add content — it is hashed, chunked and stamped with citation ids.
                </p>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Ask the knowledge base</CardTitle>
            </CardHeader>
            <CardContent>
              <form action={askQuestionAction} className="space-y-3 text-sm">
                <textarea name="question" required rows={3} placeholder="What do you want to know from approved knowledge?" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                  Ask
                </button>
              </form>
            </CardContent>
          </Card>

          {docs.length > 0 && (
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>Add content to a document</CardTitle>
              </CardHeader>
              <CardContent>
                <form action={addDocumentVersionAction} className="space-y-3 text-sm">
                  <select name="documentId" className="w-full rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-3 py-2">
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.reference} — {d.title}
                      </option>
                    ))}
                  </select>
                  <textarea name="content" required rows={6} placeholder="Paste the document content (markdown or plain text)…" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
                  <button className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                    Add version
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
