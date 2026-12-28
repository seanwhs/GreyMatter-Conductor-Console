import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { devSignInAction } from "@/app/actions/session";
import { isClerkConfigured, findDevMembers } from "@/lib/auth";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  if (isClerkConfigured()) {
    // Clerk owns sign-in when configured.
    redirect("/");
  }
  const members = await findDevMembers();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Sign in — Greymatter Conductor Console</CardTitle>
          <CardDescription>
            Clerk is not configured in this environment, so the console uses local development
            identities. Pick a member to continue. Production deployments configure Clerk keys and
            never see this page.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {members.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">
              No members found. Run <code className="rounded bg-[var(--color-muted)] px-1">npm run db:migrate</code> then <code className="rounded bg-[var(--color-muted)] px-1">npm run db:seed</code> first.
            </p>
          ) : (
            members.map((m) => (
              <form key={m.id} action={devSignInAction}>
                <input type="hidden" name="memberId" value={m.id} />
                <Button type="submit" variant="outline" className="w-full justify-between">
                  <span>
                    {m.displayName}{" "}
                    <span className="text-xs text-[var(--color-muted-foreground)]">({m.email})</span>
                  </span>
                  <span className="rounded bg-[var(--color-secondary)] px-1.5 py-0.5 text-[10px] uppercase">
                    {m.role} · {m.tenantName}
                  </span>
                </Button>
              </form>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}
