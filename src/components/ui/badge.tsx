import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-fg-2",
      success: "bg-profit-soft text-profit",
      danger: "bg-loss-soft text-loss",
      warning: "bg-[color-mix(in_oklch,var(--warn)_16%,transparent)] text-warn",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...props} />;
}

export function StatusDot({ tone }: { tone: "success" | "danger" | "warning" | "neutral" }) {
  const color = { success: "bg-profit", danger: "bg-loss", warning: "bg-warn", neutral: "bg-muted" }[tone];
  return <span aria-hidden className={cn("inline-block size-1.5 rounded-full", color)} />;
}
