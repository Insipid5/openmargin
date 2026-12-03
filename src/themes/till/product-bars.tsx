import { amount, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProductBarsProps } from "@/themes/slot-types";

/** Top products as receipt rows: name, gross profit, margin. */
export function TillProductBars({ rows }: ProductBarsProps) {
  return (
    <ul className="px-5 pb-4">
      {rows.map((p) => (
        <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-baseline gap-3 py-[7px] text-[13.5px] rule-t">
          <span className="truncate">{p.title}</span>
          <span className={cn("text-right text-[12.5px] num", p.grossProfit < 0 && "text-loss")}>{amount(p.grossProfit, { cents: false })}</span>
          <span className="text-right text-[12.5px] text-muted num">{percent(p.margin, 0)}</span>
        </li>
      ))}
    </ul>
  );
}
