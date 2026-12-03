import type { ReactNode } from "react";
import { Info } from "@/components/ui/info";
import { change, money, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OverviewHeroProps } from "@/themes/slot-types";
import { PrintOnce } from "@/themes/till/print-once";
import { COST_COLORS, HaloRing } from "./ring";

/**
 * The profit ring for the range: revenue is the circle, every cost carves a grey
 * slice, the glowing jade arc is what was kept. Beside it the legend reads the
 * same maths as a list, and the daily chart sits in the same glass sheet.
 */
export function HaloOverviewHero(p: OverviewHeroProps) {
  const [revenue, ...costs] = p.lines;
  const loss = p.netProfit < 0;
  const m = (v: number) => money(v, p.currency, { cents: false });
  const sub =
    p.margin === null ? (
      <span className="text-muted">No revenue in this range</span>
    ) : loss ? (
      <span className="text-loss">{percent(-p.margin)} of revenue lost</span>
    ) : (
      <span className="text-profit">{percent(p.margin)} of revenue kept</span>
    );

  return (
    <section aria-label="Profit ring" className="panel grid min-w-0 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] lg:rounded-[28px]">
      <div className="grid min-w-0 items-center gap-6 px-5 pt-6 pb-5 sm:grid-cols-[240px_minmax(0,1fr)] sm:px-6 lg:border-r lg:border-[var(--border)] lg:py-6">
        <div className="grid justify-items-center gap-3">
          <HaloRing
            size={240}
            width={23}
            revenue={revenue?.value ?? 0}
            costs={costs.map((c) => -c.value)}
            currency={p.currency}
            label="Net profit"
            sub={sub}
            intro
            ariaLabel={`Net profit ${m(p.netProfit)} of ${m(p.netRevenue)} net revenue`}
            value={p.netProfit}
          />
          <p className="text-[12.5px] text-muted">
            <span className={cn("font-semibold", p.delta === null ? "text-muted" : p.delta >= 0 ? "text-profit" : "text-loss")}>
              {p.delta === null ? "No prior data" : change(p.delta)}
            </span>{" "}
            vs previous {p.days} days
          </p>
        </div>

        <dl className="grid min-w-0 gap-[9px] text-[13.5px]">
          {revenue ? (
            <Row
              dot={<i className="size-2.5 rounded-full shadow-[inset_0_0_0_2px_var(--muted)]" />}
              label={revenue.label}
              hint={revenue.hint}
              value={m(revenue.value)}
              strong
              className="border-b border-[var(--border)] pb-2"
              sub={`${p.orders.toLocaleString("en-US")} orders`}
            />
          ) : null}
          {costs.map((c, i) => (
            <Row
              key={c.label}
              dot={<i className="size-2.5 rounded-full" style={{ background: COST_COLORS[i % COST_COLORS.length] }} />}
              label={c.label === "Shipping+fulfil" ? "Shipping & fulfilment" : c.label}
              hint={c.hint}
              value={money(c.value, p.currency, { cents: false })}
            />
          ))}
          <Row
            dot={<i className={cn("size-2.5 rounded-full", loss ? "bg-[var(--chart-loss)]" : "bg-[linear-gradient(135deg,var(--chart-profit-hi),var(--chart-profit))]")} />}
            label="Net profit"
            value={m(p.netProfit)}
            strong
            tone={loss ? "loss" : "profit"}
            className="border-t border-[var(--border)] pt-2"
          />
          <p className="flex items-center gap-1 pt-1 text-[12px] leading-snug text-muted">
            Shopify total sales {m(p.shopifyTotalSales)}
            <Info>
              Shopify&rsquo;s Total sales report counts taxes ({money(p.taxes, p.currency)} here). Taxes are left out of net revenue because they are not yours
              to keep. Net revenue + taxes {p.refundedTax ? <>− tax returned with refunds ({money(p.refundedTax ?? 0, p.currency)}) </> : null}= Shopify total sales.
            </Info>
          </p>
        </dl>
      </div>

      {p.chart ? <div className="min-w-0 border-t border-[var(--border)] pb-3 lg:border-t-0 lg:pt-1">{p.chart}</div> : null}
      <PrintOnce />
    </section>
  );
}

function Row({
  dot,
  label,
  hint,
  value,
  sub,
  strong,
  tone,
  className,
}: {
  dot: ReactNode;
  label: string;
  hint?: string;
  value: string;
  sub?: string;
  strong?: boolean;
  tone?: "profit" | "loss";
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-x-2.5", className)}>
      {dot}
      <dt className={cn("flex min-w-0 items-center gap-1", strong ? "font-semibold text-fg" : "text-fg-2")}>
        <span className="truncate">{label}</span>
        {hint ? <Info>{hint}</Info> : null}
      </dt>
      <dd className={cn("text-right tabular-nums", strong ? "font-[650]" : "font-[520] text-fg", tone === "profit" && "text-profit", tone === "loss" && "text-loss")}>
        {value}
      </dd>
      {sub ? <dd className="col-start-2 text-[12px] text-muted">{sub}</dd> : null}
    </div>
  );
}
