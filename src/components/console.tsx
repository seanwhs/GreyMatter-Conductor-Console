import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Status → badge variant mapping shared by every module page. */
export type StatusTone = "success" | "warning" | "destructive" | "muted" | "default" | "outline";

export function statusTone(status: string): StatusTone {
  switch (status) {
    case "approved":
    case "succeeded":
    case "pass":
    case "passed":
    case "supported":
    case "published":
    case "closed":
    case "completed":
    case "ready":
    case "authorized":
    case "executed":
    case "ok":
      return "success";
    case "pending":
    case "pending_approval":
    case "warn":
    case "warned":
    case "under_review":
    case "registered":
    case "in_progress":
    case "half_open":
    case "open":
    case "draft":
    case "preparing":
      return "warning";
    case "rejected":
    case "revoked":
    case "expired":
    case "failed":
    case "dead_letter":
    case "exceeded":
    case "fail":
    case "refused_unsupported":
    case "denied":
      return "destructive";
    case "archived":
    case "retired":
    case "cancelled":
      return "muted";
    default:
      return "outline";
  }
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = statusTone(status);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        tone === "success" && "bg-[var(--color-success)]/10 text-[var(--color-success)] ring-[var(--color-success)]/40",
        tone === "warning" && "bg-[var(--color-warning)]/15 text-[var(--color-warning)] ring-[var(--color-warning)]/40",
        tone === "destructive" && "bg-[var(--color-destructive)]/10 text-[var(--color-destructive)] ring-[var(--color-destructive)]/40",
        tone === "muted" && "bg-[var(--color-muted)] text-[var(--color-muted-foreground)] ring-transparent",
        tone === "outline" && "bg-transparent text-[var(--color-foreground)] ring-[var(--color-border)]",
        tone === "default" && "bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)] ring-transparent",
        className,
      )}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 pb-2">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-muted-foreground)]">{description}</p>
        ) : null}
      </div>
      {children ? <div className="flex items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Flash({ msg }: { msg?: string }) {
  if (!msg) return null;
  const bad = /fail|error|not |cannot|unable|exceed|denied|requires|expired|immutable|already|refused|missing|blocked/i.test(msg);
  return (
    <div
      role="status"
      className={cn(
        "mb-4 rounded-md border px-3 py-2 text-sm",
        bad
          ? "border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/5 text-[var(--color-destructive)]"
          : "border-[var(--color-success)]/40 bg-[var(--color-success)]/5 text-[var(--color-success)]",
      )}
    >
      {msg}
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="pb-2 text-sm text-[var(--color-muted-foreground)]">
      {items.map((item, i) => (
        <span key={i}>
          {i > 0 ? <span className="mx-1.5">/</span> : null}
          {item.href ? (
            <Link href={item.href} className="hover:underline">
              {item.label}
            </Link>
          ) : (
            <span className="text-[var(--color-foreground)]">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--color-border)] p-8 text-center">
      <p className="text-sm font-medium">{title}</p>
      {hint ? <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">{hint}</p> : null}
    </div>
  );
}
