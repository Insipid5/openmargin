import { money, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProductBarsProps } from "@/themes/slot-types";

/** Top products: name, gross profit, a lit margin bar and the margin. */
export function HaloProductBars({ rows, currency }: ProductBarsProps) {
  const top = Math.max(0.7, ...rows.map((r) => r.margin ?? 0));
  return (
    <ul className="px-5 pb-4" aria-label="Gross profit and margin per product">
      {rows.map((p) => {
        const loss = p.grossProfit < 0;
        return (
          <li
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-3 gap-y-1.5 border-t border-[var(--border)] py-[7px] text-[13.5px] sm:grid-cols-[minmax(0,1fr)_5.5rem_minmax(5rem,7.5rem)_2.75rem]"
          >
            <span className="truncate" title={p.title}>
              {p.title}
            </span>
            <span className={cn("text-right tabular-nums", loss && "text-loss")}>{money(p.grossProfit, currency, { cents: false })}</span>
            <span className="halo-bar order-last col-span-3 sm:order-none sm:col-span-1" aria-hidden>
              <i data-loss={loss ? "" : undefined} style={{ width: `${Math.max(2, (Math.abs(p.margin ?? 0) / top) * 100)}%` }} />
            </span>
            <span className="text-right text-[12.5px] text-muted tabular-nums">{percent(p.margin, 0)}</span>
          </li>
        );
      })}
    </ul>
  );
}
