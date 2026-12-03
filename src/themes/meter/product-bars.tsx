import { moneyCompact, percent } from "@/lib/format";
import type { ProductBarsProps } from "@/themes/slot-types";

/** Products as mixer faders: the cap sits at the product's gross margin; gross profit is engraved below. */
export function MeterProductBars({ rows, currency }: ProductBarsProps) {
  const top = Math.max(0.7, ...rows.map((r) => r.margin ?? 0));
  return (
    <ul className="grid grid-cols-4 gap-x-2 gap-y-5 px-4 pt-1 pb-4 sm:grid-cols-8" aria-label="Gross margin per product">
      {rows.map((p) => {
        const loss = p.grossProfit < 0;
        const pos = Math.min(1, Math.max(0, (p.margin ?? 0) / top));
        return (
          <li key={p.id} className="grid min-w-0 grid-rows-[auto_132px_auto] justify-items-center gap-2" title={`${p.title}: ${percent(p.margin, 0)} margin`}>
            <span className={loss ? "text-[12px] text-loss num" : "text-[12px] num"}>{percent(p.margin, 0)}</span>
            <span className="meter-slot isolate" aria-hidden>
              <span className="meter-cap" data-loss={loss ? "" : undefined} style={{ top: `${(1 - pos) * 100}%` }} />
            </span>
            <span className="w-full text-center text-[11.5px] leading-[1.25] text-fg-2">
              <span className="line-clamp-2 break-words">{p.title}</span>
              <span className={loss ? "meter-mono block text-loss" : "meter-mono block text-muted"}>{moneyCompact(p.grossProfit, currency)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
