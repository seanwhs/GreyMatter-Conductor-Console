import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { getDocument } from "@/services/memory";
import { archiveDocumentAction } from "@/app/actions/memory";
import { PageHeader, StatusBadge, Breadcrumb } from "@/components/console";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const dynamic = "force-dynamic";

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  const found = await getDocument(actor.tenantId, id);
  if (!found) notFound();
  const { document, versions, chunks } = found;

  return (
    <div className="mx-auto max-w-5xl">
      <Breadcrumb items={[{ label: "Memory", href: "/memory" }, { label: document.reference }]} />
      <PageHeader title={document.title} description={`${document.reference} · ${document.sourceType}`}>
        <StatusBadge status={document.status} />
      </PageHeader>

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle>Versions</CardTitle>
          <CardDescription>Content hash = SHA-256 over canonical JSON of the version content.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>v</TableHead>
                <TableHead>Content hash</TableHead>
                <TableHead>Chunks</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-mono text-xs">{v.version}</TableCell>
                  <TableCell className="font-mono text-xs">{v.contentHash.slice(0, 16)}…</TableCell>
                  <TableCell className="text-xs">{v.chunkCount}</TableCell>
                  <TableCell className="text-xs">{v.createdAt.toISOString().slice(0, 16).replace("T", " ")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle>Citable chunks ({chunks.length})</CardTitle>
          <CardDescription>Citation ids: DOC-XXXX#vN#cM. Only chunks of approved documents serve evidence.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {chunks.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">No content yet — add a version from the Memory page.</p>
          ) : (
            chunks.map((c) => (
              <div key={c.id} className="rounded-md border border-[var(--color-border)] p-3">
                <p className="font-mono text-xs text-[var(--color-muted-foreground)]">{c.citationId}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{c.content}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {document.status !== "archived" && (
        <Card className="mb-8">
          <CardContent className="p-4">
            <form action={archiveDocumentAction} className="flex items-center justify-between gap-3">
              <input type="hidden" name="documentId" value={document.id} />
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Archiving removes this document from citable evidence permanently.
              </p>
              <button className="rounded-md bg-[var(--color-destructive)] px-3 py-1.5 text-xs font-medium text-[var(--color-destructive-foreground)]">
                Archive document
              </button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
