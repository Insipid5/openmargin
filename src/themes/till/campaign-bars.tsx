import { amount, multiple } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CampaignBarsProps } from "@/themes/slot-types";

/** One row per campaign: name, capped ROAS bar with the break-even tick, spend, ROAS. Losers in red. */
export function TillCampaignBars({ rows, breakEven }: CampaignBarsProps) {
  const max = Math.max(6, ...rows.map((r) => r.adjustedRoas ?? 0), (breakEven ?? 0) * 1.5);
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <ul className="px-5 pb-3" aria-label="Campaign ROAS against break-even">
      {rows.map((r) => {
        const loss = r.estimatedProfit !== null && r.estimatedProfit < 0;
        return (
          <li
            key={r.id}
            className={cn("grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 gap-y-1.5 py-2 text-[13.5px] rule-t", loss && "text-loss")}
          >
            <span className="truncate" title={r.name}>
              {r.name}
            </span>
            <span className="relative order-last col-span-3 h-1.5 bg-[var(--chart-neutral)]" aria-hidden>
              <span className="absolute inset-y-0 left-0" style={{ width: at(r.adjustedRoas ?? 0), background: loss ? "var(--chart-loss)" : "var(--chart-profit)" }} />
              {breakEven ? <span className="absolute -inset-y-1 w-0.5 bg-[var(--chart-ink)]" style={{ left: at(breakEven) }} /> : null}
            </span>
            <span className="text-right text-[12.5px] text-muted num">{amount(r.spend, { cents: false })} spent</span>
            <span className="text-right text-[12.5px] num">{multiple(r.adjustedRoas)}</span>
          </li>
        );
      })}
    </ul>
  );
}
