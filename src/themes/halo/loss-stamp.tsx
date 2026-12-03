import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LossStampProps } from "@/themes/slot-types";

/** A coral pill with a lit dot: only for a real loss. Ignores the stamp-sized font Till callers pass. */
export function HaloLossStamp({ amount, currency, label = "Losing", className }: LossStampProps) {
  if (!(amount < -0.005)) return null;
  return (
    <span className={cn("halo-loss", className?.replace(/text-\[\d+px\]/g, ""))}>
      {label} {money(amount, currency, { cents: false })}
    </span>
  );
}
