import Link from "next/link";
import { requireActor } from "@/lib/auth";
import { listSentences } from "@/services/sentences";
import { createSentenceAction } from "@/app/actions/sentences";
import { PageHeader, StatusBadge, EmptyState, Flash } from "@/components/console";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SentencesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const sentences = await listSentences(actor.tenantId);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Sentences"
        description="Versioned, hash-identified standing instructions. Every change creates a new version; approval binds a specific hash."
      />
      <Flash msg={sp.msg} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>All sentences ({sentences.length})</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {sentences.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState title="No sentences yet" hint="Create the first standing instruction with the form on the right." />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ref</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>v</TableHead>
                    <TableHead>Expires</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sentences.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>
                        <Link href={`/sentences/${s.id}`} className="font-mono text-xs hover:underline">
                          {s.reference}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate">
                        <Link href={`/sentences/${s.id}`} className="hover:underline">
                          {s.title}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{s.currentVersion}</TableCell>
                      <TableCell className="text-xs">{s.expiresAt ? formatDate(s.expiresAt).slice(0, 10) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>New sentence</CardTitle>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Draft → pending approval → approved. Comma-separated lists for domains and tools.
            </p>
          </CardHeader>
          <CardContent>
            <form action={createSentenceAction} className="space-y-3 text-sm">
              <input name="title" required placeholder="Title, e.g. Support reply policy" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <textarea name="statement" required rows={4} placeholder="The exact instruction the agent must follow…" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <input name="domains" required placeholder="domains: support,billing" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <input name="permittedTools" placeholder="permitted tools: email.send,docs.search" className="w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              <select name="environment" defaultValue="production" className="w-full rounded-md border border-[var(--color-input)] bg-[var(--color-card)] px-3 py-2">
                <option value="production">production</option>
                <option value="staging">staging</option>
                <option value="development">development</option>
                <option value="internal">internal</option>
              </select>
              <label className="block text-xs text-[var(--color-muted-foreground)]">
                Expires (optional)
                <input type="date" name="expiresAt" className="mt-1 w-full rounded-md border border-[var(--color-input)] bg-transparent px-3 py-2" />
              </label>
              <button type="submit" className="w-full rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-[var(--color-primary-foreground)] hover:opacity-90">
                Create draft
              </button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
