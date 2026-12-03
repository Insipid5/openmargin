import { cn } from "@/lib/utils";

/** Till's mark: a receipt with a torn bottom edge and three printed lines. */
export function TillMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 24" aria-hidden className={cn("h-6 w-5 shrink-0", className)}>
      <path d="M3 1h14v20l-2.33-1.6L12.33 21 10 19.4 7.67 21 5.33 19.4 3 21z" fill="var(--mark-fg)" />
      <path d="M6.5 6h7M6.5 9.5h7M6.5 13h4" stroke="var(--mark-bg)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
