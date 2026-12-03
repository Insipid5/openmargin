import { money, multiple } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CampaignBarsProps } from "@/themes/slot-types";

/** Campaign ROAS as lit bars against the break-even tick; a losing campaign shows its loss in a coral pill. */
export function HaloCampaignBars({ rows, breakEven, currency }: CampaignBarsProps) {
  const max = Math.max(6, ...rows.map((r) => r.adjustedRoas ?? 0), (breakEven ?? 0) * 1.5);
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <ul className="px-5 pb-3" aria-label="Campaign ROAS against break-even">
      {rows.map((r) => {
        const loss = r.estimatedProfit !== null && r.estimatedProfit < 0;
        return (
          <li
            key={r.id}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-x-3 gap-y-1.5 border-t border-[var(--border)] py-[7px] text-[13.5px] sm:grid-cols-[minmax(0,1fr)_4.5rem_minmax(5rem,9rem)_4.5rem]",
              loss && "text-loss",
            )}
          >
            <span className="truncate" title={r.name}>
              {r.name}
            </span>
            <span className="text-right text-[12.5px] text-muted tabular-nums">{money(r.spend, currency, { cents: false })}</span>
            <span className="halo-bar order-last col-span-3 sm:order-none sm:col-span-1" aria-hidden>
              <i data-loss={loss ? "" : undefined} style={{ width: at(r.adjustedRoas ?? 0) }} />
              {breakEven ? <b style={{ left: at(breakEven) }} /> : null}
            </span>
            <span className="justify-self-end text-right text-[12.5px] tabular-nums">
              {loss ? (
                <span className="halo-loss px-2 py-0 text-[12px] before:hidden">{multiple(r.adjustedRoas)}</span>
              ) : (
                <span className="font-semibold text-profit">{multiple(r.adjustedRoas)}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
