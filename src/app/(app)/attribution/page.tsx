import Link from "next/link";
import { DataTable, type Column } from "@/components/data-table";
import { KpiGrid } from "@/components/kpi";
import { PixelWarnings } from "@/components/pixel-warnings";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { requireViewer } from "@/lib/auth";
import { clampLookback, loadAttribution, pixelHealth } from "@/lib/attribution/data";
import { pixelWarnings } from "@/lib/attribution/health";
import { isModel, MODEL_HINTS, MODEL_NAMES, MODELS, type Model } from "@/lib/attribution/models";
import { requireStoreData } from "@/lib/data";
import { integer, money, multiple, percent } from "@/lib/format";
import { param, rangeFromParams, type SearchParams } from "@/lib/range";
import { cn } from "@/lib/utils";

export const metadata = { title: "Attribution" };

const LOOKBACKS = [7, 14, 30, 60, 90];

const tab = (active: boolean) =>
  cn("flex h-7 items-center rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap text-fg-2 hover:text-fg", active && "bg-surface-2 text-fg ring-1 ring-border");

export default async function AttributionPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const sp = await searchParams;
  const range = await rangeFromParams(searchParams);
  const rawModel = param(sp, "model");
  const model: Model = isModel(rawModel) ? rawModel : "last_non_direct";
  const lookbackParam = param(sp, "lookback");
  const [data, health] = await Promise.all([loadAttribution(range, model, lookbackParam ? clampLookback(lookbackParam) : undefined), pixelHealth()]);
  const { report, currency: c } = data;
  const warnings = pixelWarnings({ ...health, matchRate: data.matchRate, eligibleOrders: data.eligibleOrders });

  const rangeQuery: Record<string, string> = range.preset ? { range: String(range.preset) } : { from: range.from, to: range.to };
  const href = (q: Record<string, string>) =>
    `/attribution?${new URLSearchParams({ ...rangeQuery, model, ...(lookbackParam ? { lookback: String(report.lookbackDays) } : {}), ...q })}`;

  const paidSpend = report.channels.reduce((s, r) => s + (r.spend ?? 0), 0);
  const paidRevenue = report.channels.filter((r) => r.spend !== null).reduce((s, r) => s + r.revenue, 0);

  const channelColumns: Column[] = [
    { key: "channelName", label: "Channel" },
    { key: "orders", label: "Orders", format: "decimal", hint: "Orders credited to the channel; fractional under linear and position-based." },
    { key: "revenue", label: "Revenue", format: "money", hint: "Sales and shipping credited under this model: after discounts, before refunds, without tax." },
    { key: "spend", label: "Spend", format: "money", hint: "Ad spend in the range: Meta synced, other channels typed in or imported." },
    { key: "roas", label: "ROAS", format: "multiple", warnBelow: 1, hint: "Credited revenue ÷ spend." },
    { key: "contribution", label: "Contribution", format: "money", signed: true, hint: "Credited revenue − COGS − shipping − payment fees, before ads." },
    { key: "profit", label: "Profit after ads", format: "money", signed: true, hint: "Contribution − spend." },
  ];
  const campaignColumns: Column[] = [
    { key: "campaignLabel", label: "Campaign" },
    { key: "channelName", label: "Channel", className: "text-left" },
    { key: "orders", label: "Orders", format: "decimal" },
    { key: "revenue", label: "Revenue", format: "money" },
    { key: "spend", label: "Spend", format: "money", hint: "Known for Meta campaigns matched by utm_campaign (campaign id or name)." },
    { key: "roas", label: "ROAS", format: "multiple", warnBelow: 1 },
    { key: "profit", label: "Profit after ads", format: "money", signed: true },
  ];
  const metaColumns: Column[] = [
    { key: "campaign", label: "Meta campaign" },
    { key: "spend", label: "Spend", format: "money" },
    { key: "metaRevenue", label: "Meta-reported revenue", format: "money", hint: "Purchase value Meta attributes (its own attribution setting, views included)." },
    { key: "metaRoas", label: "Meta ROAS", format: "multiple" },
    { key: "pixelRevenue", label: "Pixel revenue", format: "money", hint: "Revenue credited by the OpenMargin pixel under the selected model." },
    { key: "pixelRoas", label: "Pixel ROAS", format: "multiple", warnBelow: 1 },
    { key: "gap", label: "Meta over pixel", format: "percent", hint: "How much more revenue Meta claims than the pixel credits." },
    { key: "pixelProfit", label: "Pixel profit", format: "money", signed: true },
  ];

  return (
    <>
      <PageHeader
        title="Attribution"
        description="Which channels and campaigns brought the orders, from your own Shopify pixel: every visit's UTM tags, ad click ids and referrer, joined to the order it led to."
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div className="grid gap-4">
        <PixelWarnings warnings={warnings} />

        <KpiGrid
          className="md:grid-cols-4"
          items={[
            {
              label: "Orders with a journey",
              short: "Matched",
              value: `${integer(report.matchedOrders)} of ${integer(report.orders)}`,
              hint: "Orders the pixel saw being placed (checkout completed), joined by order id. The rest are shown as not matched, never guessed.",
              sub: data.matchRate !== null ? `${percent(data.matchRate, 0)} since the pixel's first event` : "No pixel events yet",
            },
            {
              label: "Attributed revenue",
              short: "Attributed",
              value: money(report.matchedRevenue, c),
              hint: "Net sales of the matched orders; every model shares exactly this amount.",
              sub: `${money(report.unmatched.revenue, c)} not matched`,
            },
            {
              label: "Paid ROAS (pixel)",
              short: "Paid ROAS",
              value: multiple(paidSpend > 0 ? paidRevenue / paidSpend : null),
              hint: "Revenue the model credits to paid channels ÷ their spend.",
              sub: `${money(paidSpend, c)} spend`,
            },
            {
              label: "Touchpoints per order",
              short: "Touchpoints",
              value: data.avgTouchpoints === null ? "—" : data.avgTouchpoints.toFixed(1),
              hint: `Sessions in the ${report.lookbackDays}-day lookback window before each matched order. A session ends after 30 minutes without an event or when a new source arrives.`,
              sub: `${report.lookbackDays}-day lookback`,
            },
          ]}
        />

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-1">
            <div role="tablist" aria-label="Attribution model" className="flex max-w-full flex-wrap gap-0.5 rounded-lg border border-border bg-surface p-0.5 shadow-[var(--shadow)]">
              {MODELS.map((m) => (
                <Link key={m} role="tab" aria-selected={model === m} href={href({ model: m })} className={tab(model === m)} title={MODEL_HINTS[m]}>
                  {MODEL_NAMES[m].replace(" (40/20/40)", "")}
                </Link>
              ))}
            </div>
            <nav aria-label="Lookback window" className="flex flex-wrap items-center gap-1 text-[13px]">
              <span className="mr-1 text-muted">Lookback</span>
              {LOOKBACKS.map((d) => (
                <Link key={d} href={href({ lookback: String(d) })} aria-current={report.lookbackDays === d ? "page" : undefined} className={tab(report.lookbackDays === d)}>
                  {d}d
                </Link>
              ))}
            </nav>
          </div>
          <PanelHeader title={`Channels · ${MODEL_NAMES[model]}`} description={MODEL_HINTS[model]} />
          <DataTable
            caption="Attributed revenue and profit by channel"
            currency={c}
            columns={channelColumns}
            initialSort={{ key: "revenue", dir: "desc" }}
            rows={report.channels.map((r) => ({ id: r.key, ...r }))}
            empty="No orders with a pixel journey in this range."
          />
          <p className="border-t border-border px-5 py-3 text-[13px] text-muted" data-testid="unmatched">
            Not matched to a pixel journey: <span className="text-fg-2 num">{integer(report.unmatched.orders)}</span> orders,{" "}
            <span className="text-fg-2 num">{money(report.unmatched.revenue, c)}</span> revenue. Shares are split in whole cents and add up to each order&apos;s revenue
            exactly.
          </p>
        </Panel>

        <Panel>
          <PanelHeader title="Campaigns" description="Grouped by channel and utm_campaign. Meta campaigns are matched by campaign id or name, so their spend and ROAS are known." />
          <DataTable
            caption="Attributed revenue by campaign"
            currency={c}
            columns={campaignColumns}
            initialSort={{ key: "revenue", dir: "desc" }}
            rows={report.campaigns.slice(0, 50).map((r) => ({ id: r.key, ...r, campaignLabel: r.campaign ?? "(no campaign tag)" }))}
            empty="No tagged campaigns in this range."
          />
        </Panel>

        <Panel>
          <PanelHeader
            title="Pixel against Meta-reported"
            description="Meta counts a purchase after any click or view in its own window, across devices. The pixel credits only visits it saw, under the model above. The truth is usually in between; a large gap means Meta is claiming sales your site cannot see it drive."
          />
          <DataTable
            caption="Pixel-attributed revenue against Meta-reported revenue per campaign"
            currency={c}
            columns={metaColumns}
            initialSort={{ key: "spend", dir: "desc" }}
            rows={report.meta.map((r) => ({
              id: r.campaignId ?? "untagged",
              ...r,
              gap: r.pixelRevenue > 0 && r.metaRevenue > 0 ? r.metaRevenue / r.pixelRevenue - 1 : null,
            }))}
            empty="No Meta spend in this range."
          />
        </Panel>
      </div>
    </>
  );
}
