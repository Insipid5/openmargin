import { cn } from "@/lib/utils";

/** Halo's mark: a ring with its kept arc lit, from 12 o'clock. */
export function HaloMark({ className }: { className?: string }) {
  const s = 24;
  const w = 4.6;
  const r = (s - w) / 2;
  const C = 2 * Math.PI * r;
  return (
    <svg viewBox={`0 0 ${s} ${s}`} aria-hidden className={cn("size-6 shrink-0", className)}>
      <circle cx={12} cy={12} r={r} fill="none" stroke="var(--fg)" strokeOpacity={0.16} strokeWidth={w} />
      <circle
        cx={12}
        cy={12}
        r={r}
        fill="none"
        stroke="var(--chart-profit)"
        strokeWidth={w}
        strokeLinecap="round"
        strokeDasharray={`${C * 0.3 - w} ${C}`}
        strokeDashoffset={-w / 2}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}
