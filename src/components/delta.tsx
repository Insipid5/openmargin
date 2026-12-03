import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { change } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Change badge. `goodWhen` says whether a rise is good (revenue) or bad (CAC). */
export function Delta({ value, goodWhen = "up", className }: { value: number | null; goodWhen?: "up" | "down" | "neutral"; className?: string }) {
  if (value === null || !Number.isFinite(value)) {
    return <span className={cn("text-xs text-muted", className)}>no prior data</span>;
  }
  const flat = Math.abs(value) < 0.0005;
  const good = flat || goodWhen === "neutral" ? null : (value > 0) === (goodWhen === "up");
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium num",
        good === null ? "text-muted" : good ? "text-profit" : "text-loss",
        className,
      )}
    >
      {!flat ? <Icon className="size-3.5" aria-hidden /> : null}
      {change(value)}
      <span className="sr-only">{good === null ? "" : good ? " (better)" : " (worse)"} versus previous period</span>
    </span>
  );
}
