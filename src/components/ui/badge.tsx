import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
  {
    variants: {
      variant: {
        default: "bg-[var(--color-secondary)] text-[var(--color-secondary-foreground)] ring-transparent",
        outline: "bg-transparent text-[var(--color-foreground)] ring-[var(--color-border)]",
        success: "bg-[var(--color-success)]/10 text-[var(--color-success)] ring-[var(--color-success)]/40",
        warning: "bg-[var(--color-warning)]/15 text-[var(--color-warning)] ring-[var(--color-warning)]/40",
        destructive:
          "bg-[var(--color-destructive)]/10 text-[var(--color-destructive)] ring-[var(--color-destructive)]/40",
        muted: "bg-[var(--color-muted)] text-[var(--color-muted-foreground)] ring-transparent",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
