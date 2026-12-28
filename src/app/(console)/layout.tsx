import { SignOutButton } from "@clerk/nextjs";
import { isClerkConfigured, requireActor } from "@/lib/auth";
import Link from "next/link";
import { devSignOutAction } from "@/app/actions/session";
import { PageHelp } from "@/components/page-help";
import { Button } from "@/components/ui/button";

/**
 * Console shell: sidebar + header. (Kept in (console) route group so the
 * sign-in page renders without the chrome.)
 */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();

  const nav = [
    { href: "/", label: "Overview" },
    { href: "/sentences", label: "Sentences" },
    { href: "/gates", label: "Gates" },
    { href: "/queue", label: "Queue" },
    { href: "/memory", label: "Memory" },
    { href: "/capacity", label: "Capacity" },
    { href: "/handover", label: "Handover" },
    { href: "/reserved", label: "Reserved" },
    { href: "/audit", label: "Audit" },
    { href: "/settings", label: "Settings" },
  ];

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-card)] px-3 py-4 md:flex">
        <Link href="/" className="mb-4 px-2 text-sm font-bold tracking-tight">
          Greymatter <span className="text-[var(--color-muted-foreground)]">Console</span>
        </Link>
        <nav className="flex flex-col gap-0.5">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-1.5 text-sm text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto px-2 pt-4 text-xs text-[var(--color-muted-foreground)]">
          <p className="font-medium text-[var(--color-foreground)]">{actor.displayName}</p>
          <p>{actor.email}</p>
          <p className="mt-1 uppercase tracking-wide">{actor.role} · {actor.tenantName}</p>
          {isClerkConfigured() ? (
            <div className="mt-2">
              <SignOutButton>
                <Button type="button" variant="outline" size="sm" className="w-full">
                  Sign out
                </Button>
              </SignOutButton>
            </div>
          ) : (
            <form action={devSignOutAction} className="mt-2">
              <Button type="submit" variant="outline" size="sm" className="w-full">
                Sign out
              </Button>
            </form>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-card)] px-4 py-2.5 md:hidden">
          <Link href="/" className="text-sm font-bold">
            Greymatter
          </Link>
          <span className="text-xs text-[var(--color-muted-foreground)]">
            {actor.role} · {actor.tenantName}
          </span>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-[var(--color-border)] px-3 py-2 md:hidden">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-md px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <main className="min-w-0 flex-1 px-4 py-5 md:px-6">
          <PageHelp />
          {children}
        </main>
      </div>
    </div>
  );
}
