import { Info } from "@/components/ui/info";
import { change, money, multiple, percent, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OverviewHeroProps } from "@/themes/slot-types";
import { PrintOnce } from "@/themes/till/print-once";
import { MeterCount } from "./count";
import { LedMatrix, NeedleDial } from "./instruments";

/** Splits 100 segments between parts by the largest-remainder rule, so they always add up to 100. */
export function segments(parts: number[], total = 100): number[] {
  const sum = parts.reduce((a, b) => a + Math.max(0, b), 0);
  if (!(sum > 0)) return parts.map(() => 0);
  const raw = parts.map((p) => (Math.max(0, p) / sum) * total);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

const SHADES = [0.34, 0.22, 0.14, 0.46, 0.27];

/**
 * The OM-1 readout: net profit in dot-matrix on a black screen with the daily LED
 * chart, a needle dial for MER against break-even, and a strip of where revenue went.
 * Powers on once per session (LEDs sweep, figure counts up, needle swings in).
 */
export function MeterOverviewHero(p: OverviewHeroProps) {
  const [revenue, ...costs] = p.lines;
  const loss = p.netProfit < 0;
  const m = (v: number) => money(v, p.currency, { cents: false });
  const below = p.mer !== null && p.breakEven !== null && p.mer < p.breakEven;
  const parts = [...costs.map((c) => -c.value), Math.max(0, p.netProfit)];
  const segs = segments(parts);
  const names = [...costs.map((c) => (c.label === "Shipping+fulfil" ? "Shipping" : c.label)), "Profit"];
  const rev = revenue?.value ?? 0;

  return (
    <section aria-label="Profit readout" data-boot className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_296px]">
        <div className="meter-screen grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-5 pt-4 pb-4 sm:px-7 sm:pt-5">
          <div className="meter-screen-text min-w-0">
            <p className="meter-mono meter-dim">
              net profit, {shortDay(p.from)} – {shortDay(p.to)}
            </p>
            <p className="meter-dot mt-2 text-[44px] sm:text-[84px] xl:text-[92px]" data-loss={loss ? "" : undefined} data-testid="meter-total">
              <MeterCount value={p.netProfit} currency={p.currency} />
            </p>
          </div>
          <dl className="meter-screen-text meter-mono meter-dim grid content-start justify-items-end gap-y-0.5 text-right">
            <dd className="meter-dot text-[22px] sm:text-[30px]" data-loss={loss ? "" : undefined}>
              {p.margin === null ? "--" : percent(p.margin)}
            </dd>
            <dt className="mb-2">margin</dt>
            <dd className="meter-dot text-[22px] sm:text-[30px]" data-loss={p.delta !== null && p.delta < 0 ? "" : undefined}>
              {p.delta === null ? "--" : change(p.delta)}
            </dd>
            <dt>
              vs prev<span className="hidden sm:inline">ious</span> {p.days} days
            </dt>
          </dl>
          <div className="col-span-2 mt-4 min-w-0">
            <LedMatrix daily={p.daily} label={`Net profit per day, ${p.daily.filter((d) => d.netProfit < 0).length} loss days`} />
            <div className="meter-mono meter-dim mt-1.5 flex justify-between">
              <span>{p.daily[0] ? shortDay(p.daily[0].day) : ""}</span>
              <span>{p.daily.some((d) => d.netProfit < 0) ? <span className="text-[var(--signal)]">● loss day</span> : null}</span>
              <span>{p.daily.length ? shortDay(p.daily[p.daily.length - 1]!.day) : ""}</span>
            </div>
          </div>
        </div>

        <div className="meter-module flex min-w-0 flex-col px-4 pt-3.5 pb-3.5">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Marketing efficiency</h2>
          <p className="meter-mono text-muted">revenue per $1 of ads</p>
          <div className="mx-auto mt-2 w-full max-w-[190px] sm:max-w-[230px]">
            <NeedleDial value={p.mer} breakEven={p.breakEven} />
          </div>
          <div className="-mt-3 flex items-baseline justify-center gap-2">
            <span className="meter-readout text-[40px]" data-loss={below ? "" : undefined}>
              {multiple(p.mer)}
            </span>
            <span className="meter-mono text-muted">mer</span>
          </div>
          <p className={cn("meter-mono mt-1 text-center", below ? "text-loss" : "text-muted")}>
            {below ? "below break-even: ads lose money" : `break-even ${multiple(p.breakEven)}`}
          </p>
          <p className="meter-mono text-center text-muted">meta says {multiple(p.metaRoas)}</p>
        </div>
      </div>

      <div className="meter-module min-w-0 px-5 pt-4 pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Where {m(rev)} went</h2>
          <p className="meter-mono flex items-center gap-1 text-muted">
            {p.orders.toLocaleString("en-US")} orders, shopify total sales {m(p.shopifyTotalSales)}
            <Info>
              Shopify&rsquo;s Total sales report counts taxes ({money(p.taxes, p.currency)} here). Taxes are left out of net revenue because they are not yours
              to keep. Net revenue + taxes {p.refundedTax ? <>− tax returned with refunds ({money(p.refundedTax ?? 0, p.currency)}) </> : null}= Shopify total sales.
            </Info>
          </p>
        </div>
        <div className="mt-3 flex h-[30px] gap-[2px] sm:gap-[3px]" aria-hidden>
          {segs.flatMap((n, gi) =>
            Array.from({ length: n }, (_, k) => (
              <i
                key={`${gi}-${k}`}
                className="flex-1 rounded-[2px]"
                style={{ background: gi === segs.length - 1 ? "var(--fg)" : `color-mix(in srgb, var(--fg) ${SHADES[gi % SHADES.length]! * 100}%, transparent)` }}
              />
            )),
          )}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3 xl:grid-cols-6">
          {names.map((name, i) => {
            const isProfit = i === names.length - 1;
            const value = isProfit ? p.netProfit : costs[i]!.value;
            return (
              <div key={name} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-[12.5px] text-muted">
                  <i
                    aria-hidden
                    className="inline-block h-3 w-1.5 rounded-[1px]"
                    style={{ background: isProfit ? (loss ? "var(--signal)" : "var(--fg)") : `color-mix(in srgb, var(--fg) ${SHADES[i % SHADES.length]! * 100}%, transparent)` }}
                  />
                  <span className="truncate">{name}</span>
                  {!isProfit && costs[i]!.hint ? <Info>{costs[i]!.hint}</Info> : null}
                </dt>
                <dd className={cn("text-[14px] font-medium tabular-nums", isProfit && "font-semibold", isProfit && loss && "text-loss")}>{m(value)}</dd>
              </div>
            );
          })}
        </dl>
      </div>
      <PrintOnce />
    </section>
  );
}
