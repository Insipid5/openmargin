import { money } from "@/lib/format";
import type { LossStampProps } from "@/themes/slot-types";
import { Stamp } from "./paper";

/** "LOSING −$1,434": stamped only when the amount is a real loss. */
export function TillLossStamp({ amount, currency, label = "Losing", className }: LossStampProps) {
  if (!(amount < -0.005)) return null;
  return (
    <Stamp className={className}>
      {label} {money(amount, currency, { cents: false })}
    </Stamp>
  );
}
