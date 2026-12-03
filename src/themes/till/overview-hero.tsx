import Link from "next/link";
import { Info } from "@/components/ui/info";
import { amount, change, multiple, percent, receiptDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OverviewHeroProps } from "@/themes/slot-types";
import { CountUp } from "./count-up";
import { TillLossStamp } from "./loss-stamp";
import { Barcode, Line, Paper, Rule } from "./paper";
import { PrintOnce } from "./print-once";

/** The true-profit receipt for the selected range. Prints in line by line on the first visit of a session. */
export function TillOverviewHero(p: OverviewHeroProps) {
  const [revenue, ...costs] = p.lines;
  const sameYear = p.from.slice(0, 4) === p.to.slice(0, 4);
  const loss = p.netProfit < 0;
  return (
    <section aria-label="Profit receipt" className="relative">
      <Paper print className="px-6 pt-5 pb-5 uppercase">
        <div className="rc-head">
          <p className="rc-total text-[14px] tracking-[0.02em]">{p.store}</p>
          <p className="rc-muted">True profit receipt</p>
          <p className="rc-muted">
            {receiptDay(p.from, !sameYear)} – {receiptDay(p.to)} &nbsp; {p.days} days
          </p>
        </div>
        <Rule />
        {revenue ? (
          <Line
            label={
              <>
                {revenue.label}
                {revenue.hint ? <Info className="ml-1 normal-case">{revenue.hint}</Info> : null}
              </>
            }
            value={amount(revenue.value)}
            sub={<span className="uppercase">&nbsp;&nbsp;{p.orders.toLocaleString("en-US")} orders</span>}
          />
        ) : null}
        {costs.map((l) => (
          <Line
            key={l.label}
            label={
              <>
                {l.label}
                {l.hint ? <Info className="ml-1 normal-case">{l.hint}</Info> : null}
              </>
            }
            value={amount(l.value)}
          />
        ))}
        <Rule />
        <Line label="Net profit" value={amount(p.netProfit)} total tone={loss ? "loss" : undefined} />
        <p className={cn("rc-big mt-3 mb-1 text-[56px]", loss && "rc-loss")} data-testid="receipt-total">
          <CountUp value={p.netProfit} currency={p.currency} />
        </p>
        <p className="text-center rc-muted">
          {p.margin === null ? "No revenue in this range" : loss ? `${percent(-p.margin)} of every dollar lost` : `${percent(p.margin)} of every dollar kept`}
        </p>
        <p className="mt-0.5 text-center normal-case">
          <span className={cn("font-bold", p.delta === null ? "rc-muted" : p.delta >= 0 ? "rc-profit" : "rc-loss")}>{p.delta === null ? "no prior data" : change(p.delta)}</span>
          <span className="rc-muted"> vs previous {p.days} days</span>
        </p>
        <Rule />
        <Line label="MER / break-even" value={`${multiple(p.mer).replace("×", "x")} / ${multiple(p.breakEven).replace("×", "x")}`} tone={p.mer !== null && p.breakEven !== null && p.mer < p.breakEven ? "loss" : undefined} />
        <Line label="Meta says" value={multiple(p.metaRoas).replace("×", "x")} />
        <Line label="CAC" value={amount(p.cac)} />
        {p.topProducts.length ? (
          <>
            <Rule />
            <p className="rc-muted">Top sellers by profit</p>
            {p.topProducts.map((t) => (
              <Line key={t.id} label={<span className="block truncate">{t.title}</span>} value={amount(t.grossProfit, { cents: false })} tone={t.grossProfit < 0 ? "loss" : undefined} />
            ))}
          </>
        ) : null}
        {p.losing.count > 0 ? (
          <Line
            className="mt-1"
            tone="loss"
            label={
              <Link href="/ads" className="rc-loss">
                {p.losing.count} {p.losing.count === 1 ? "campaign" : "campaigns"} losing
              </Link>
            }
            value={amount(p.losing.profit, { cents: false })}
          />
        ) : null}
        <Rule />
        <Line
          tone="muted"
          label={
            <>
              Shopify total sales
              <Info className="ml-1 normal-case">
                Shopify&rsquo;s Total sales report counts taxes ({amount(p.taxes)} here). Taxes are left out of net revenue because they are not yours to
                keep. Net revenue + taxes {p.refundedTax ? <>− tax returned with refunds ({amount(p.refundedTax ?? 0)}) </> : null}= Shopify total sales.
              </Info>
            </>
          }
          value={amount(p.shopifyTotalSales)}
        />
        <Barcode seed={`${p.from}${p.to}`} />
        <p className="mt-1.5 text-center text-[10.5px] tracking-[0.04em] rc-muted">Openmargin &nbsp; self-hosted &nbsp; AGPL-3.0</p>
        {loss ? (
          <div className="pointer-events-none absolute top-[44%] right-2">
            <TillLossStamp amount={p.netProfit} currency={p.currency} label="Loss" className="text-[22px]" />
          </div>
        ) : null}
      </Paper>
      <PrintOnce />
    </section>
  );
}
