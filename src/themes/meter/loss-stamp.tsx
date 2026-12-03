import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LossStampProps } from "@/themes/slot-types";

/** A lit signal LED and the loss in mono: only for a real loss. Ignores the stamp-sized font Till callers pass. */
export function MeterLossStamp({ amount, currency, label = "Losing", className }: LossStampProps) {
  if (!(amount < -0.005)) return null;
  return (
    <span className={cn("meter-loss", className?.replace(/text-\[\d+px\]/g, ""))}>
      {label.toLowerCase()} {money(amount, currency, { cents: false })}
    </span>
  );
}
