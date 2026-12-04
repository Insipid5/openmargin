import Link from "next/link";
import { switchStoreAction } from "@/app/store-actions";
import { ProfitChart } from "@/components/charts/profit-chart";
import { KpiGrid } from "@/components/kpi";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { costSettings, loadLineFacts, loadPeriodFacts } from "@/lib/data";
import { integer, money, multiple, percent } from "@/lib/format";
import { fxTable, getInstance } from "@/lib/fx";
import { aggregateAds, combineSeries, combineSummaries, dailySeries, daysBetween, pctChange, previousRange, productProfit, rateInto, summarize, type DateRange } from "@/lib/metrics";
import { heroLines, overviewHeroProps } from "@/lib/overview-hero";
import { withStore } from "@/lib/stores";
import type { Store } from "@/db/schema";
import { cn } from "@/lib/utils";
import { THEMES } from "@/themes/registry";
import { currentTheme } from "@/themes/server";
import { themeSlots } from "@/themes/slots";

/** One store's numbers for the range, in its own currency. */
async function storePart(store: Store, range: DateRange) {
  return withStore(store.id, async () => {
    const [{ current, previous, settings }, lines] = await Promise.all([loadPeriodFacts(range), loadLineFacts(range)]);
    const costs = costSettings(settings);
    const cur = summarize(current.orders, current.refunds, current.ads, costs, { from: range.from, to: range.to });
    const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, previousRange(range));
    const campaigns = aggregateAds(current.ads, "campaign", { netRevenue: cur.netRevenue, contributionRateBeforeAds: cur.contributionRateBeforeAds });
    return {
      store,
      currency: settings.currency,
      cur,
      prev,
      series: dailySeries(current.orders, current.refunds, current.ads, costs, range.from, range.to),
      products: productProfit(lines).slice(0, 5),
      losing: campaigns.filter((c) => c.estimatedProfit !== null && c.estimatedProfit < 0),
    };
  });
}

/**
 * The combined "All stores" overview: every store the viewer can see, converted into
 * the reporting currency with the rates under Stores & currency, then added up.
 * Stores without a rate are left out and named.
 */
export async function CombinedOverview({ stores, range }: { stores: Store[]; range: DateRange & { preset: number | null; today: string } }) {
  const days = daysBetween(range.from, range.to);
  const [inst, parts, slots, { theme }] = await Promise.all([getInstance(), Promise.all(stores.map((s) => storePart(s, range))), themeSlots(), currentTheme()]);
  const { OverviewHero } = slots;
  const layout = THEMES[theme].overview;
  const rc = inst.reportingCurrency;
  const table = fxTable(inst);
  const rated = parts.map((p) => ({ ...p, rate: rateInto(p.currency, rc, table) }));
  const included = rated.filter((p): p is typeof p & { rate: number } => p.rate !== null);
  const skipped = rated.filter((p) => p.rate === null);
  const cur = combineSummaries(included.map((p) => ({ summary: p.cur, rate: p.rate })));
  const prev = combineSummaries(included.map((p) => ({ summary: p.prev, rate: p.rate })));
  const series = combineSeries(included.map((p) => ({ series: p.series, rate: p.rate })));
  const topProducts = included
    .flatMap((p) => p.products.map((x) => ({ id: `${p.store.id}:${x.id}`, title: x.title, grossProfit: x.grossProfit * p.rate })))
    .sort((a, b) => b.grossProfit - a.grossProfit)
    .slice(0, 3);
  const losing = included.flatMap((p) => p.losing.map((c) => (c.estimatedProfit ?? 0) * p.rate));
  const m = (v: number | null) => money(v, rc);
  const d = (a: number | null, b: number | null) => pctChange(a, b);
  const foreign = included.filter((p) => p.currency !== rc);
  const rateNote = foreign.length
    ? `${[...new Set(foreign.map((p) => p.currency))].map((c) => `1 ${c} = ${included.find((p) => p.currency === c)!.rate} ${rc}`).join(", ")} (${
        inst.fxSource === "ecb" ? `ECB reference rates of ${inst.fxDate}` : `typed in${inst.fxDate ? ` on ${inst.fxDate}` : ""}`
      })`
    : null;

  const chartBody = (
    <>
      <PanelHeader title="Daily profit and ad spend, all stores" description={`Every store added up per calendar day, in ${rc}.`} />
      <ProfitChart data={series} currency={rc} />
    </>
  );

  return (
    <>
      <PageHeader
        title="All stores"
        description={`${included.length} store${included.length === 1 ? "" : "s"} combined in ${rc}. Each store's own pages keep its own currency.`}
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div role="note" data-testid="fx-note" className="mb-4 grid gap-1 rounded-[var(--radius-control)] border border-border bg-surface-2 px-4 py-2.5 text-[13px] text-fg-2">
        <p>
          <b className="font-semibold text-fg">Converted to {rc}.</b> {rateNote ? `Rates: ${rateNote}.` : `Every store reports in ${rc}: nothing is converted.`} Ratios such as
          MER and margin are worked out from the converted totals. Days are each store&apos;s own calendar days.{" "}
          <Link href="/stores" className="font-medium text-profit hover:underline">
            Rates and reporting currency
          </Link>
        </p>
        {skipped.length ? (
          <p className="text-loss">
            Left out, no rate into {rc}: {skipped.map((p) => `${p.store.name} (${p.currency})`).join(", ")}.
          </p>
        ) : null}
      </div>

      <div className={cn("grid items-start gap-5 xl:gap-6", layout.hero === "side" && "lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]")}>
        <div className={cn(layout.hero === "side" && "lg:sticky lg:top-6")}>
          <OverviewHero
            {...overviewHeroProps({
              store: "All stores",
              from: range.from,
              to: range.to,
              days,
              currency: rc,
              cur,
              delta: d(cur.netProfit, prev.netProfit),
              topProducts,
              losing: { count: losing.length, profit: losing.reduce((n, x) => n + x, 0) },
              daily: series.map((p) => ({ day: p.day, netProfit: p.netProfit })),
              lines: heroLines(cur, `Every store's net revenue converted to ${rc} and added up.`, false),
            })}
            chart={layout.heroHoldsChart ? chartBody : undefined}
          />
        </div>
        <div className="grid min-w-0 gap-4">
          {layout.heroHoldsChart ? null : <Panel className="pb-3">{chartBody}</Panel>}
          <KpiGrid
            items={[
              { label: "Net revenue", value: m(cur.netRevenue), delta: d(cur.netRevenue, prev.netRevenue), sub: `${integer(cur.orders)} orders` },
              { label: "Net profit", value: m(cur.netProfit), delta: d(cur.netProfit, prev.netProfit), sub: `${percent(cur.margin, 1)} margin` },
              { label: "MER", value: multiple(cur.mer), delta: d(cur.mer, prev.mer), hint: "Combined net revenue ÷ combined ad spend, both in the reporting currency." },
              { label: "Break-even MER", short: "Break-even", value: multiple(cur.breakEvenRoas), delta: d(cur.breakEvenRoas, prev.breakEvenRoas), goodWhen: "down" },
              { label: "Ad spend", value: m(cur.adSpend), delta: d(cur.adSpend, prev.adSpend), goodWhen: "neutral" },
              { label: "New customers", value: integer(cur.newCustomers), delta: d(cur.newCustomers, prev.newCustomers), hint: "Added up per store: a customer of two stores counts twice." },
              { label: "Customer acquisition cost", short: "CAC", value: m(cur.cac), delta: d(cur.cac, prev.cac), goodWhen: "down" },
              { label: "Average order value", short: "AOV", value: m(cur.aov), delta: d(cur.aov, prev.aov) },
            ]}
          />
          <Panel>
            <PanelHeader title="By store" description={`Each store in its own currency, and its share of the ${rc} total.`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]" aria-label="Stores compared">
                <thead className="label text-muted">
                  <tr>
                    {["Store", "Net revenue", `In ${rc}`, "Ad spend", "Net profit", "MER", "Margin", ""].map((x, i) => (
                      <th key={x || "open"} scope="col" className={cn("px-5 py-2 font-medium", i === 0 ? "text-left" : "text-right")}>
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rated.map((p) => (
                    <tr key={p.store.id} className="rule-t">
                      <th scope="row" className="px-5 py-2 text-left font-medium">
                        {p.store.name} <Badge className="ml-1 font-mono">{p.currency}</Badge>
                      </th>
                      <td className="px-5 py-2 text-right tabular-nums">{money(p.cur.netRevenue, p.currency)}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{p.rate === null ? <Badge tone="danger">No rate</Badge> : m(p.cur.netRevenue * p.rate)}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{money(p.cur.adSpend, p.currency)}</td>
                      <td className={cn("px-5 py-2 text-right tabular-nums", p.cur.netProfit < 0 && "text-loss")}>{money(p.cur.netProfit, p.currency)}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{multiple(p.cur.mer)}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{percent(p.cur.margin, 1)}</td>
                      <td className="px-5 py-2 text-right">
                        <form action={switchStoreAction.bind(null, p.store.id)}>
                          <button type="submit" className="rounded text-[13px] font-medium text-profit hover:underline">
                            Open
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
