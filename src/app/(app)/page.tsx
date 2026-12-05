import { Download } from "lucide-react";
import { ConversionNotice } from "@/components/conversion-notice";
import Link from "next/link";
import { ProfitChart } from "@/components/charts/profit-chart";
import { KpiGrid } from "@/components/kpi";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { costSettings, dataStart, loadLineFacts, loadPeriodFacts, requireStoreData, storeName } from "@/lib/data";
import { integer, money, multiple, percent } from "@/lib/format";
import { aggregateAds, dailySeries, daysBetween, pctChange, previousRange, productProfit, summarize } from "@/lib/metrics";
import { param, rangeFromParams, type SearchParams } from "@/lib/range";
import { overviewHeroProps } from "@/lib/overview-hero";
import { visibleStores } from "@/lib/stores";
import { CombinedOverview } from "./combined-overview";
import { cn } from "@/lib/utils";
import { requireViewer } from "@/lib/auth";
import { getPrefs } from "@/lib/prefs";
import { redirect } from "next/navigation";
import { THEMES } from "@/themes/registry";
import { currentTheme } from "@/themes/server";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Overview" };

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  const query = await searchParams;
  // "/" without anything else is where a sign-in lands: Today, when the store has chosen it.
  if (Object.keys(query).length === 0 && (await getPrefs()).homePage === "today") redirect("/today");
  if (param(query, "view") === "all") {
    const stores = await visibleStores();
    if (stores.length > 1) return <CombinedOverview stores={stores} range={await rangeFromParams(searchParams)} />;
  }
  await requireStoreData();

  const range = await rangeFromParams(searchParams);
  const days = daysBetween(range.from, range.to);
  const [{ current, previous, settings }, lines, starts, store, slots, { theme }] = await Promise.all([
    loadPeriodFacts(range),
    loadLineFacts(range),
    dataStart(),
    storeName(),
    themeSlots(),
    currentTheme(),
  ]);
  const { OverviewHero, LossStamp, ProductBars, CampaignBars } = slots;
  const layout = THEMES[theme].overview;
  const costs = costSettings(settings);
  const cur = summarize(current.orders, current.refunds, current.ads, costs, { from: range.from, to: range.to });
  const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, previousRange(range));
  const series = dailySeries(current.orders, current.refunds, current.ads, costs, range.from, range.to);
  const products = productProfit(lines);
  const campaigns = aggregateAds(current.ads, "campaign", { netRevenue: cur.netRevenue, contributionRateBeforeAds: cur.contributionRateBeforeAds }).sort(
    (a, b) => b.spend - a.spend,
  );
  const losing = campaigns.filter((x) => x.estimatedProfit !== null && x.estimatedProfit < 0);
  const losingProfit = losing.reduce((n, x) => n + (x.estimatedProfit ?? 0), 0);
  const c = settings.currency;
  const m = (v: number | null) => money(v, c);
  const d = (a: number | null, b: number | null) => pctChange(a, b);
  const rangeQuery = new URLSearchParams(range.preset ? { range: String(range.preset) } : { from: range.from, to: range.to });
  const lossDays = series.filter((p) => p.netProfit < 0).length;
  const best = series.reduce((a, b) => (b.netProfit > a.netProfit ? b : a), series[0]!);

  const chartBody = (
    <>
      <PanelHeader
        title="Daily profit and ad spend"
        description={
          lossDays === 0
            ? `Every day in this range was profitable. Best day: ${best ? `${shortDate(best.day)}, ${money(best.netProfit, c, { cents: false })}` : "none"}.`
            : `${series.length - lossDays} of ${series.length} days made money; ${lossDays} lost money.`
        }
      />
      <ProfitChart data={series} currency={c} />
    </>
  );

  const hero = (
    <OverviewHero
      {...overviewHeroProps({
        store,
        from: range.from,
        to: range.to,
        days,
        currency: c,
        cur,
        delta: d(cur.netProfit, prev.netProfit),
        topProducts: products.slice(0, 3).map((p) => ({ id: p.id, title: p.title, grossProfit: p.grossProfit })),
        losing: { count: losing.length, profit: losingProfit },
        daily: series.map((p) => ({ day: p.day, netProfit: p.netProfit })),
      })}
      chart={layout.heroHoldsChart ? chartBody : undefined}
    />
  );

  const kpis = (
    <KpiGrid
      items={[
        {
          label: "Net revenue",
          value: m(cur.netRevenue),
          delta: d(cur.netRevenue, prev.netRevenue),
          hint: "Gross sales − discounts − refunds + shipping charged, without tax. Cancelled and test orders are left out.",
          sub: `${integer(cur.orders)} orders`,
        },
        {
          label: "Average order value",
          short: "AOV",
          value: m(cur.aov),
          delta: d(cur.aov, prev.aov),
          hint: "Like Shopify: (gross sales − discounts) ÷ orders, before shipping and tax.",
        },
        {
          label: "MER",
          value: multiple(cur.mer),
          delta: d(cur.mer, prev.mer),
          hint: "Marketing efficiency ratio (also called blended ROAS): net revenue ÷ total ad spend. Uses your real Shopify revenue, not what Meta claims.",
          sub: `Meta says ${multiple(cur.metaRoas)}`,
        },
        {
          label: "Break-even MER",
          short: "Break-even",
          value: multiple(cur.breakEvenRoas),
          delta: d(cur.breakEvenRoas, prev.breakEvenRoas),
          goodWhen: "down",
          hint: "The MER at which ads pay for themselves: net revenue ÷ (net revenue − COGS − shipping − fees). Below this, ads lose money. The figure under it also covers fixed costs and expenses: the MER the whole business needs to break even.",
          sub: `With fixed costs ${multiple(cur.fullBreakEvenMer)}`,
        },
        {
          label: "Contribution margin",
          short: "Contribution",
          value: m(cur.contributionMargin),
          delta: d(cur.contributionMargin, prev.contributionMargin),
          hint: "Net revenue − COGS − shipping − payment fees − ad spend, before fixed costs.",
          sub: `${percent(cur.contributionMarginRate, 0)} of revenue`,
        },
        {
          label: "New customers",
          value: integer(cur.newCustomers),
          delta: d(cur.newCustomers, prev.newCustomers),
          hint: "Orders in this range that were the customer's first order. Uses Shopify's own first-order date, so customers who bought before your synced history count as returning.",
          sub: `${percent(cur.orders ? cur.returningOrders / cur.orders : null, 0)} returning`,
        },
        { label: "Customer acquisition cost", short: "CAC", value: m(cur.cac), delta: d(cur.cac, prev.cac), goodWhen: "down", hint: "Ad spend ÷ first-time customers." },
        {
          label: "New-customer ROAS",
          short: "NC-ROAS",
          value: multiple(cur.ncRoas),
          delta: d(cur.ncRoas, prev.ncRoas),
          hint: "Revenue from first orders (after their refunds) ÷ ad spend. Shows whether ads bring in new buyers or mostly re-sell to existing ones.",
        },
      ]}
    />
  );

  const lists = (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel>
        <PanelHeader
          title="Profit by product"
          description="Gross profit after cost of goods and refunds, and its margin."
          actions={
            <Link href={`/products?${rangeQuery}`} className="rounded-md text-[13px] font-medium text-profit hover:underline">
              All products
            </Link>
          }
        />
        <ProductBars
          currency={c}
          rows={products.slice(0, 8).map((p) => ({ id: p.id, title: p.title, grossProfit: p.grossProfit, margin: p.margin, netSales: p.netSales }))}
        />
      </Panel>
      <Panel className="relative">
        <PanelHeader
          title="Ad campaigns"
          description={cur.breakEvenRoas ? `Capped ROAS per campaign against your ${multiple(cur.breakEvenRoas)} break-even line.` : "Capped ROAS per campaign."}
          actions={
            <Link href={`/ads?${rangeQuery}`} className="rounded-md text-[13px] font-medium text-profit hover:underline">
              All ads
            </Link>
          }
        />
        {campaigns.length === 0 ? (
          <p className="px-5 pb-5 text-[13px] text-muted">No ad spend in this range.</p>
        ) : (
          <CampaignBars currency={c} rows={campaigns.slice(0, 7)} breakEven={cur.breakEvenRoas} />
        )}
        {losing.length ? (
          <div className="flex justify-center px-5 pt-1 pb-6">
            <LossStamp amount={losingProfit} currency={c} className="text-[22px]" />
          </div>
        ) : null}
      </Panel>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Overview"
        description="Profit after every cost: product, shipping, payment fees, ads and overheads."
        actions={
          <>
            <DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />
            <Button asChild variant="outline" size="md">
              <a href={`/api/export/daily?${new URLSearchParams({ from: range.from, to: range.to })}`} download>
                <Download aria-hidden />
                Export CSV
              </a>
            </Button>
          </>
        }
      />

      <AdDataNotice adsFrom={starts.ads} ordersFrom={starts.orders} rangeFrom={range.from} />
      <ConversionNotice from={range.from} to={range.to} />
      <div data-print-scope className={cn("grid items-start gap-5 xl:gap-6", layout.hero === "side" && "lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]")}>
        <div className={cn(layout.hero === "side" && "lg:sticky lg:top-6")}>{hero}</div>

        <div className="grid min-w-0 gap-4">
          {layout.heroHoldsChart ? null : <Panel className="pb-3">{chartBody}</Panel>}
          {kpis}
          {lists}
        </div>
      </div>
    </>
  );
}

const shortDate = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Says so when the range starts before the first day of ad data, where MER and CAC would look too good. */
function AdDataNotice({ adsFrom, ordersFrom, rangeFrom }: { adsFrom: string | null; ordersFrom: string | null; rangeFrom: string }) {
  if (!adsFrom || !ordersFrom || adsFrom <= rangeFrom || adsFrom <= ordersFrom) return null;
  return (
    <p role="note" className="mb-4 rounded-[var(--radius-control)] border border-border bg-surface-2 px-4 py-2.5 text-[13px] text-fg-2">
      Ad data starts on {adsFrom}. Days before that count no ad spend, so MER and CAC for this range look better than they were.
    </p>
  );
}
