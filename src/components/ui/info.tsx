import { Info as InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Small "how is this calculated" hint. Shows on hover and keyboard focus. */
export function Info({ children, className, side = "top" }: { children: ReactNode; className?: string; side?: "top" | "bottom" }) {
  return (
    <span className={cn("group/info relative inline-flex align-middle", className)}>
      <button
        type="button"
        aria-label="How this is calculated"
        className="inline-flex size-4 items-center justify-center rounded-full text-muted hover:text-fg focus-visible:text-fg"
      >
        <InfoIcon className="size-3.5" aria-hidden />
      </button>
      <span
        role="tooltip"
        className={cn(
          // display:none while hidden, so closed tooltips never widen the page on small screens.
          "pointer-events-none absolute left-1/2 z-50 hidden w-64 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2 text-left text-xs leading-relaxed font-normal text-fg-2 shadow-lg group-hover/info:block group-focus-within/info:block",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
        )}
      >
        {children}
      </span>
    </span>
  );
}
