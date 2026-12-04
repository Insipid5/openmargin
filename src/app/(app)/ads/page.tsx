import { ChevronRight } from "lucide-react";
import { ConversionNotice } from "@/components/conversion-notice";
import Link from "next/link";
import { RoasChart } from "@/components/charts/roas-chart";
import { DataTable, type Column } from "@/components/data-table";
import { KpiGrid } from "@/components/kpi";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { costSettings, loadPeriodFacts, requireStoreData } from "@/lib/data";
import { money, multiple, percent } from "@/lib/format";
import { CHANNEL_LABEL } from "@/lib/ad-spend";
import { aggregateAds, daysBetween, pctChange, previousRange, ratio, summarize, type AdChannel, type AdLevel } from "@/lib/metrics";
import { param, rangeFromParams, type SearchParams } from "@/lib/range";
import { cn } from "@/lib/utils";
import { requireViewer } from "@/lib/auth";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Ads" };

const LEVELS: { level: AdLevel; label: string }[] = [
  { level: "campaign", label: "Campaigns" },
  { level: "adset", label: "Ad sets" },
  { level: "ad", label: "Ads" },
];

export default async function AdsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const sp = await searchParams;
  const range = await rangeFromParams(searchParams);
  const days = daysBetween(range.from, range.to);
  const level = (["campaign", "adset", "ad"] as const).find((l) => l === param(sp, "level")) ?? "campaign";
  const channels = ["meta", "google", "tiktok", "bing", "pinterest", "other"] as const;
  const channel: AdChannel | "all" = channels.find((ch) => ch === param(sp, "channel")) ?? "all";
  const campaignId = param(sp, "campaign");
  const adsetId = param(sp, "adset");

  const { current, previous, settings } = await loadPeriodFacts(range);
  const costs = costSettings(settings);
  const cur = summarize(current.orders, current.refunds, current.ads, costs, { from: range.from, to: range.to });
  const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, previousRange(range));
  const store = { netRevenue: cur.netRevenue, contributionRateBeforeAds: cur.contributionRateBeforeAds };
  const metaShare = ratio(cur.metaPurchaseValue, cur.netRevenue);

  const inChannel = (a: { channel?: AdChannel }) => channel === "all" || (a.channel ?? "meta") === channel;
  const filtered = current.ads.filter((a) => inChannel(a) && (!campaignId || a.campaignId === campaignId) && (!adsetId || a.adsetId === adsetId));
  // Capping always uses every channel's claimed revenue, so a row's capped ROAS does not change with the filter.
  const keep = new Set(aggregateAds(filtered, level, store).map((r) => r.id));
  const rows = aggregateAds(current.ads.filter((a) => (!campaignId || a.campaignId === campaignId) && (!adsetId || a.adsetId === adsetId)), level, store).filter((r) => keep.has(r.id));
  const presentChannels = [...new Set(current.ads.map((a) => a.channel ?? "meta"))];
  const campaigns = aggregateAds(current.ads, "campaign", store);
  const campaignName = campaignId ? current.ads.find((a) => a.campaignId === campaignId)?.campaignName : undefined;
  const adsetName = adsetId ? current.ads.find((a) => a.adsetId === adsetId)?.adsetName : undefined;
  const be = cur.breakEvenRoas;
  const losing = be === null ? [] : campaigns.filter((x) => x.adjustedRoas !== null && x.adjustedRoas < be);
  const losingSpend = losing.reduce((sum, x) => sum + x.spend, 0);
  const losingProfit = losing.reduce((sum, x) => sum + Math.min(0, x.estimatedProfit ?? 0), 0);
  const { LossStamp } = await themeSlots();

  const rangeQuery: Record<string, string> = range.preset ? { range: String(range.preset) } : { from: range.from, to: range.to };
  const channelQuery: Record<string, string> = channel === "all" ? {} : { channel };
  const href = (q: Record<string, string>) => `/ads?${new URLSearchParams({ ...rangeQuery, ...channelQuery, ...q })}`;
  const c = settings.currency;

  const columns: Column[] = [
    { key: "name", label: level === "campaign" ? "Campaign" : level === "adset" ? "Ad set" : "Ad" },
    { key: "channelLabel", label: "Channel" },
    { key: "spend", label: "Spend", format: "money" },
    { key: "purchases", label: "Purchases", format: "int" },
    { key: "cpa", label: "CPA", format: "moneyCents", hint: "Spend ÷ Meta-reported purchases" },
    { key: "ctr", label: "CTR", format: "percent" },
    {
      key: "metaRoas",
      label: "Platform ROAS",
      format: "multiple",
      hint: "Purchase value the platform attributes ÷ spend (for Meta, each ad set's attribution setting, as in Ads Manager; for other channels, the conversion value you entered)",
    },
    {
      key: "adjustedRoas",
      label: "Capped ROAS",
      format: "multiple",
      warnBelow: cur.breakEvenRoas ?? undefined,
      hint: "Meta ROAS scaled down so all campaigns together never claim more revenue than the store took in. A proportional share, not attribution. Red when below break-even.",
    },
    { key: "estimatedProfit", label: "Est. profit", format: "money", signed: true, hint: "Capped revenue × contribution margin before ads − spend. An estimate, not attribution." },
  ];

  return (
    <>
      <PageHeader
        title="Ads"
        description="Meta campaigns and other channels judged by the revenue that actually reached your store, not only what the ad platform reports."
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <ConversionNotice from={range.from} to={range.to} />

      <div className="grid gap-4">
        <KpiGrid
          items={[
            {
              label: "Ad spend",
              value: money(cur.adSpend, c),
              delta: pctChange(cur.adSpend, prev.adSpend),
              goodWhen: "neutral",
              hint: "Meta ad spend from the ad account's daily insights, plus spend entered for other channels (Other ad spend page).",
              sub: cur.adSpend > cur.metaSpend ? `${money(cur.metaSpend, c)} Meta · ${money(cur.adSpend - cur.metaSpend, c)} other` : `${money(cur.adSpend / days, c)} a day`,
            },
            {
              label: "Meta-reported ROAS",
              value: multiple(cur.metaRoas),
              delta: pctChange(cur.metaRoas, prev.metaRoas),
              hint: "What Ads Manager shows: purchase value Meta attributes ÷ Meta spend, using each ad set's attribution setting (usually 7-day click, 1-day view).",
            },
            {
              label: "MER",
              value: multiple(cur.mer),
              delta: pctChange(cur.mer, prev.mer),
              hint: "Marketing efficiency ratio (blended ROAS): net revenue in Shopify ÷ total ad spend.",
              sub: metaShare !== null ? `Meta claims ${percent(metaShare, 0)} of store revenue` : undefined,
            },
            {
              label: "Campaigns below break-even",
              short: "Below break-even",
              value: be === null ? "—" : `${losing.length} of ${campaigns.length}`,
              hint: "Campaigns whose capped ROAS is under the break-even MER: after product, shipping and payment costs, their spend earns back less than it costs.",
              sub: be === null ? undefined : `${money(losingSpend, c)} spend · break-even ${multiple(be)}`,
            },
          ]}
          className="md:grid-cols-4"
        />

        <Panel className="pb-4">
          <PanelHeader
            title="Return on ad spend by campaign"
            description="Campaigns whose capped bar ends left of the dashed break-even line lose money after product, shipping and payment costs."
            actions={<LossStamp amount={losingProfit} currency={c} className="mt-1 mr-2 text-[20px]" />}
          />
          <RoasChart data={campaigns.map((x) => ({ name: x.name, metaRoas: x.metaRoas, adjustedRoas: x.adjustedRoas }))} breakEven={cur.breakEvenRoas} />
        </Panel>

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[13px]">
              <Link href={href({})} className={cn("rounded font-medium", campaignId ? "text-muted hover:text-fg" : "text-fg")}>
                All campaigns
              </Link>
              {campaignName ? (
                <>
                  <ChevronRight className="size-3.5 text-muted" aria-hidden />
                  <Link
                    href={href({ level: "adset", campaign: campaignId! })}
                    className={cn("truncate rounded font-medium", adsetId ? "text-muted hover:text-fg" : "text-fg")}
                  >
                    {campaignName}
                  </Link>
                </>
              ) : null}
              {adsetName ? (
                <>
                  <ChevronRight className="size-3.5 text-muted" aria-hidden />
                  <span className="truncate font-medium text-fg">{adsetName}</span>
                </>
              ) : null}
            </nav>
            <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Channel" className="flex flex-wrap gap-1 text-[13px]">
              {(["all", ...presentChannels] as const).map((ch) => (
                <Link
                  key={ch}
                  href={`/ads?${new URLSearchParams({ ...rangeQuery, ...(ch === "all" ? {} : { channel: ch }) })}`}
                  aria-current={channel === ch ? "page" : undefined}
                  className={cn("rounded-md px-2 py-1 font-medium text-fg-2 hover:text-fg", channel === ch && "bg-surface-2 text-fg ring-1 ring-border")}
                >
                  {ch === "all" ? "All channels" : CHANNEL_LABEL[ch]}
                </Link>
              ))}
            </nav>
            <div role="tablist" aria-label="Level" className="flex rounded-lg border border-border bg-surface p-0.5 shadow-[var(--shadow)]">
              {LEVELS.map((l) => (
                <Link
                  key={l.level}
                  role="tab"
                  aria-selected={level === l.level}
                  href={href({ level: l.level, ...(campaignId ? { campaign: campaignId } : {}), ...(adsetId && l.level === "ad" ? { adset: adsetId } : {}) })}
                  className={cn(
                    "flex h-7 items-center rounded-md px-2.5 text-[13px] font-medium text-fg-2 hover:text-fg",
                    level === l.level && "bg-surface-2 text-fg ring-1 ring-border",
                  )}
                >
                  {l.label}
                </Link>
              ))}
            </div>
            </div>
          </div>
          <DataTable
            caption="Ad performance"
            currency={c}
            columns={columns}
            initialSort={{ key: "spend", dir: "desc" }}
            empty="No ad spend in this range. Connect Meta on the Connections page, enter other channels on the Other ad spend page, or pick a longer range."
            rows={rows.map((r) => ({
              ...r,
              channelLabel: CHANNEL_LABEL[r.channel],
              sub: level === "campaign" ? null : r.parentName,
              href: level === "campaign" ? href({ level: "adset", campaign: r.id }) : level === "adset" ? href({ level: "ad", campaign: r.parentId ?? "", adset: r.id }) : undefined,
            }))}
          />
        </Panel>
      </div>
    </>
  );
}
