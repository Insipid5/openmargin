import { cn } from "@/lib/utils";

/** Meter's mark: a key with a 4×4 dot matrix lit as a rising readout. */
export function MeterMark({ className }: { className?: string }) {
  const dots = [];
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      const lit = r >= 3 - c;
      dots.push(<circle key={`${c}${r}`} cx={6 + c * 4} cy={6 + r * 4} r={1.3} fill="var(--mark-fg)" opacity={lit ? 1 : 0.28} />);
    }
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-6 shrink-0", className)}>
      <rect x={1} y={1} width={22} height={22} rx={6} fill="var(--mark-bg)" />
      {dots}
    </svg>
  );
}
