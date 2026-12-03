import { money, multiple } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CampaignBarsProps } from "@/themes/slot-types";

const SEGS = 30;

/** Campaigns as level meters: lit segments up to the capped ROAS, the break-even line in signal orange. Losers light orange. */
export function MeterCampaignBars({ rows, breakEven, currency }: CampaignBarsProps) {
  const max = Math.max(6, ...rows.map((r) => r.adjustedRoas ?? 0), (breakEven ?? 0) * 1.5);
  return (
    <ul className="grid gap-3 px-5 pt-1 pb-4" aria-label="Campaign ROAS against break-even">
      {rows.map((r) => {
        const loss = r.estimatedProfit !== null && r.estimatedProfit < 0;
        const on = Math.round((Math.min(max, r.adjustedRoas ?? 0) / max) * SEGS);
        return (
          <li
            key={r.id}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-x-3 gap-y-1.5 text-[13px] md:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_4.5rem_3.5rem]",
              loss && "text-loss",
            )}
          >
            <span className="truncate" title={r.name}>
              {r.name}
            </span>
            <span className="meter-segs order-last col-span-3 md:order-none md:col-span-1" data-loss={loss ? "" : undefined} aria-hidden>
              {Array.from({ length: SEGS }, (_, i) => (
                <i key={i} data-on={i < on ? "" : undefined} />
              ))}
              {breakEven ? <b style={{ left: `${Math.min(100, (breakEven / max) * 100)}%` }} /> : null}
            </span>
            <span className="meter-mono text-right text-muted">{money(r.spend, currency, { cents: false })}</span>
            <span className="text-right text-[12.5px] num">{multiple(r.adjustedRoas)}</span>
          </li>
        );
      })}
    </ul>
  );
}
