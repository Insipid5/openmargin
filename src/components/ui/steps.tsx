import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Numbered steps with exactly one number per step. The number is drawn by CSS (a counter in
 * ::before with empty alt text), so it is not part of the step's text: copying the page, reader
 * modes and screen readers get "1. Open …", never "1. 1Open …". `items` must all have text.
 */
export function StepList({ items, variant = "compact", className, label }: { items: ReactNode[]; variant?: "guide" | "compact"; className?: string; label?: string }) {
  return (
    <ol aria-label={label} className={cn("steps", variant === "guide" ? "steps-guide grid gap-2.5" : "steps-compact grid gap-1", className)}>
      {items.map((item, i) => (
        <li key={i} data-step={i + 1}>
          {item}
        </li>
      ))}
    </ol>
  );
}
