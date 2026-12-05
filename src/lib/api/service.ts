import "server-only";
import { z } from "zod";
import { costSettings, dataStart, getSettings, loadCustomerOrders, loadLineFacts, loadMonthlyAcquisition, loadPeriodFacts, settingsFor, spendConversions, describeConversion, storeToday } from "@/lib/data";
import { currentStoreId, visibleStores, withStore } from "@/lib/stores";
import {
  aggregateAds,
  cohortLtv,
  daysBetween,
  eachDay,
  explainBridge,
  pctChange,
  previousRange,
  productProfit,
  profitBridge,
  ratio,
  resolveRange,
  summarize,
  type DateRange,
  type ProductStats,
  type Summary,
} from "@/lib/metrics";
import { fmtMoney } from "@/lib/notify/format";
import { CHANNEL_NAMES } from "@/lib/attribution/channels";
import { loadAttribution, loadOrderJourney, resolveOrderId } from "@/lib/attribution/data";
import { MODELS } from "@/lib/attribution/models";
import type { AttributionRow } from "@/lib/attribution/report";

/*
 * The read-only API: the JSON behind /api/v1/* and the MCP tools. Every function
 * reads through the session- or token-checked loaders in src/lib/data.ts.
 * Money is in the store currency, rounded to cents; ratios are plain numbers (1.5 = 150 %).
 */

export class ApiInputError extends Error {
  override name = "ApiInputError";
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The stores this token or session may read, and the one a request without ?store= reads. */
export async function storesReport() {
  const [stores, current] = await Promise.all([visibleStores(), currentStoreId()]);
  const rows = await Promise.all(stores.map(async (s) => ({ s, settings: await settingsFor(s.id) })));
  return {
    default: current,
    stores: rows.map(({ s, settings }) => ({ id: s.id, name: s.name, currency: settings.currency, timezone: settings.timezone })),
  };
}

/** Runs `fn` for the store named in a tool call's `store` argument (checked), or the request's store. */
export async function inStore<T>(store: unknown, fn: () => Promise<T>): Promise<T> {
  if (store === undefined || store === null || store === "") return fn();
  const id = Number(store);
  if (!Number.isInteger(id) || id <= 0) throw new ApiInputError("store must be a store id (see list_stores).");
  return withStore(id, fn);
}
const r4 = (n: number | null) => (n === null ? null : Math.round(n * 10_000) / 10_000);

export const rangeInput = z.object({
  range: z.preprocess((v) => (v === undefined || v === "" ? undefined : String(v)), z.enum(["7", "30", "90"], { message: "range must be 7, 30 or 90" }).optional()),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "from must be YYYY-MM-DD").optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "to must be YYYY-MM-DD").optional(),
});

/** ?range=7|30|90 or ?from=YYYY-MM-DD&to=YYYY-MM-DD (default: the last 30 days, ending today in the store's timezone). */
export async function apiRange(input: Record<string, unknown>): Promise<DateRange & { days: number }> {
  const parsed = rangeInput.safeParse(input);
  if (!parsed.success) throw new ApiInputError(parsed.error.issues[0]?.message ?? "Invalid range");
  const { from, to, range } = parsed.data;
  if ((from && !to) || (!from && to)) throw new ApiInputError("Give both from and to, or neither.");
  if (from && to && from > to) throw new ApiInputError("from must be on or before to.");
  if (from && to && daysBetween(from, to) > 731) throw new ApiInputError("The longest range is two years.");
  const r = resolveRange({ range: range === undefined ? undefined : String(range), from, to }, await storeToday());
  return { from: r.from, to: r.to, days: daysBetween(r.from, r.to) };
}

const SUMMARY_FIELDS = [
  "orders",
  "units",
  "grossSales",
  "discounts",
  "refunds",
  "shippingRevenue",
  "taxes",
  "netRevenue",
  "shopifyTotalSales",
  "cogs",
  "grossProfit",
  "shippingCost",
  "paymentFees",
  "adSpend",
  "metaSpend",
  "contributionMargin",
  "fixedCosts",
  "netProfit",
  "margin",
  "mer",
  "breakEvenRoas",
  "fullBreakEvenMer",
  "aov",
  "newCustomers",
  "returningOrders",
  "cac",
  "ncRoas",
  "metaRoas",
] as const satisfies readonly (keyof Summary)[];

const RATIO_FIELDS = new Set(["margin", "mer", "breakEvenRoas", "fullBreakEvenMer", "ncRoas", "metaRoas"]);

function pickSummary(s: Summary) {
  const out: Record<string, number | null> = {};
  for (const k of SUMMARY_FIELDS) {
    const v = s[k];
    out[k] = v === null ? null : RATIO_FIELDS.has(k) ? r4(v) : Number.isInteger(v) ? v : r2(v);
  }
  return out;
}

export async function profitSummary(range: DateRange & { days: number }) {
  const { current, previous, settings } = await loadPeriodFacts(range);
  const costs = costSettings(settings);
  const cur = summarize(current.orders, current.refunds, current.ads, costs, { from: range.from, to: range.to });
  const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, previousRange(range));
  const conversions = await spendConversions(range);
  return {
    range: { from: range.from, to: range.to, days: range.days },
    previousRange: previousRange(range),
    currency: settings.currency,
    /** Ad spend converted from another currency (amounts above are in `currency`). */
    adSpendConversions: conversions.map((c) => ({ ...c, note: describeConversion(c) })),
    current: pickSummary(cur),
    previous: pickSummary(prev),
    change: {
      netRevenue: r4(pctChange(cur.netRevenue, prev.netRevenue)),
      netProfit: r4(pctChange(cur.netProfit, prev.netProfit)),
      adSpend: r4(pctChange(cur.adSpend, prev.adSpend)),
      mer: r4(pctChange(cur.mer, prev.mer)),
    },
  };
}

export const DAILY_COLUMNS = [
  ["date", "Date"],
  ["orders", "Orders"],
  ["grossSales", "Gross sales"],
  ["discounts", "Discounts"],
  ["refunds", "Refunds"],
  ["shippingRevenue", "Shipping charged"],
  ["taxes", "Taxes"],
  ["netRevenue", "Net revenue"],
  ["cogs", "COGS"],
  ["shippingCost", "Shipping & fulfilment"],
  ["paymentFees", "Payment fees"],
  ["adSpend", "Ad spend"],
  ["contributionMargin", "Contribution margin"],
  ["fixedCosts", "Fixed costs"],
  ["netProfit", "Net profit"],
  ["newCustomers", "New customers"],
] as const;

export type DailyRow = Record<(typeof DAILY_COLUMNS)[number][0], number | string>;

export async function dailyRows(range: DateRange): Promise<{ currency: string; rows: DailyRow[] }> {
  const { current, settings } = await loadPeriodFacts(range);
  const costs = costSettings(settings);
  const by = <T extends { day: string }>(xs: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) (m.get(x.day) ?? m.set(x.day, []).get(x.day)!).push(x);
    return m;
  };
  const o = by(current.orders),
    r = by(current.refunds),
    a = by(current.ads);
  const rows = eachDay(range.from, range.to).map((day) => {
    const s = summarize(o.get(day) ?? [], r.get(day) ?? [], a.get(day) ?? [], costs, { from: day, to: day });
    const row = { date: day } as DailyRow;
    for (const [key] of DAILY_COLUMNS) if (key !== "date") row[key] = r2(s[key]);
    return row;
  });
  return { currency: settings.currency, rows };
}

export async function dailyPnl(range: DateRange & { days: number }) {
  const { currency, rows } = await dailyRows(range);
  return { range: { from: range.from, to: range.to, days: range.days }, currency, days: rows };
}

function productJson(p: ProductStats): Record<string, unknown> {
  return {
    id: p.id,
    title: p.title,
    units: p.units,
    orders: p.orders,
    netSales: r2(p.netSales),
    refunds: r2(p.refunds),
    cogs: r2(p.cogs),
    grossProfit: r2(p.grossProfit),
    margin: r4(p.margin),
    refundRate: r4(p.refundRate),
    shippingAndFees: r2(p.orderCosts),
    contributionBeforeAds: r2(p.contributionBeforeAds),
    breakEvenRoas: r4(p.breakEvenRoas),
    maxCpa: p.maxCpa === null ? null : r2(p.maxCpa),
  };
}

export async function productsReport(range: DateRange & { days: number }, limit = 100) {
  const [settings, lines] = await Promise.all([getSettings(), loadLineFacts(range)]);
  const products = productProfit(lines).slice(0, limit);
  return {
    range: { from: range.from, to: range.to, days: range.days },
    currency: settings.currency,
    products: products.map((p) => ({ ...productJson(p), variants: p.variants.map(productJson) })),
  };
}

export const campaignInput = z.object({
  level: z.enum(["campaign", "adset", "ad"]).default("campaign"),
  channel: z.enum(["all", "meta", "google", "tiktok", "bing", "pinterest", "other"]).default("all"),
});

export async function campaignsReport(range: DateRange & { days: number }, opts: z.input<typeof campaignInput> = {}) {
  const parsed = campaignInput.safeParse(opts);
  if (!parsed.success) throw new ApiInputError(parsed.error.issues[0]?.message ?? "Invalid level or channel");
  const { level, channel } = parsed.data;
  const { current, settings } = await loadPeriodFacts(range);
  const cur = summarize(current.orders, current.refunds, current.ads, costSettings(settings), { from: range.from, to: range.to });
  const store = { netRevenue: cur.netRevenue, contributionRateBeforeAds: cur.contributionRateBeforeAds };
  const ads = channel === "all" ? current.ads : current.ads.filter((a) => (a.channel ?? "meta") === channel);
  // Capping uses every channel's claims, so filtering by channel does not change a row's capped ROAS.
  const all = aggregateAds(current.ads, level, store);
  const ids = new Set(aggregateAds(ads, level, store).map((r) => r.id));
  return {
    range: { from: range.from, to: range.to, days: range.days },
    currency: settings.currency,
    level,
    channel,
    breakEvenRoas: r4(cur.breakEvenRoas),
    rows: all
      .filter((r) => ids.has(r.id))
      .map((r) => ({
        id: r.id,
        name: r.name,
        channel: r.channel,
        parentId: r.parentId,
        parentName: r.parentName,
        spend: r2(r.spend),
        impressions: r.impressions,
        clicks: r.clicks,
        purchases: r2(r.purchases),
        purchaseValue: r2(r.purchaseValue),
        ctr: r4(r.ctr),
        cpa: r.cpa === null ? null : r2(r.cpa),
        platformRoas: r4(r.metaRoas),
        cappedRoas: r4(r.adjustedRoas),
        estimatedProfit: r.estimatedProfit === null ? null : r2(r.estimatedProfit),
        belowBreakEven: cur.breakEvenRoas !== null && r.adjustedRoas !== null && r.adjustedRoas < cur.breakEvenRoas,
      })),
  };
}

export async function cohortsReport() {
  const [settings, orders, acquisition, today, starts] = await Promise.all([getSettings(), loadCustomerOrders(), loadMonthlyAcquisition(), storeToday(), dataStart()]);
  const cohorts = cohortLtv(orders, today, starts.orders ?? undefined);
  return {
    currency: settings.currency,
    asOf: today,
    cohorts: cohorts.map((c) => {
      const a = acquisition.get(c.cohort);
      return {
        cohort: c.cohort,
        customers: c.customers,
        firstOrderValue: r2(c.firstOrderValue),
        ltv30: c.ltv[30] === null ? null : r2(c.ltv[30]),
        ltv60: c.ltv[60] === null ? null : r2(c.ltv[60]),
        ltv90: c.ltv[90] === null ? null : r2(c.ltv[90]),
        repeatRate90: r4(c.repeatRate90),
        cac: a ? (ratio(a.spend, a.newCustomers) === null ? null : r2(ratio(a.spend, a.newCustomers)!)) : null,
      };
    }),
  };
}

/** The profit bridge between `range` and the same-length period before it, with a deterministic explanation. */
export async function profitChange(range: DateRange & { days: number }) {
  const { current, previous, settings } = await loadPeriodFacts(range);
  const costs = costSettings(settings);
  const cur = summarize(current.orders, current.refunds, current.ads, costs, { from: range.from, to: range.to });
  const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, previousRange(range));
  const bridge = profitBridge(prev, cur);
  const prevRange = previousRange(range);
  return {
    range: { from: range.from, to: range.to, days: range.days },
    previousRange: prevRange,
    currency: settings.currency,
    bridge,
    explanation: explainBridge(bridge, (n) => fmtMoney(n, settings.currency)),
  };
}

const LOOKBACK_MSG = "lookback must be 1–90 days";

export const attributionInput = z.object({
  model: z.enum(MODELS, { message: `model must be one of ${MODELS.join(", ")}` }).default("last_non_direct"),
  lookback: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number({ message: LOOKBACK_MSG }).int(LOOKBACK_MSG).min(1, LOOKBACK_MSG).max(90, LOOKBACK_MSG).optional(),
  ),
});

/** Pixel attribution per channel and campaign under one model, with Meta's own numbers next to it. */
export async function attributionApi(range: DateRange & { days: number }, opts: Record<string, unknown> = {}) {
  const parsed = attributionInput.safeParse(opts);
  if (!parsed.success) throw new ApiInputError(parsed.error.issues[0]?.message ?? "Invalid model or lookback");
  const { model, lookback } = parsed.data;
  const data = await loadAttribution(range, model, lookback);
  const r = data.report;
  const row = (x: AttributionRow, withCampaign: boolean) => ({
    channel: x.channel,
    channelName: x.channelName,
    ...(withCampaign ? { campaign: x.campaign } : {}),
    orders: x.orders,
    revenue: r2(x.revenue),
    spend: x.spend === null ? null : r2(x.spend),
    roas: r4(x.roas),
    contribution: r2(x.contribution),
    profit: x.profit === null ? null : r2(x.profit),
  });
  return {
    range: { from: range.from, to: range.to, days: range.days },
    currency: data.currency,
    model,
    lookbackDays: r.lookbackDays,
    orders: r.orders,
    matchedOrders: r.matchedOrders,
    matchRate: r4(data.matchRate),
    revenue: r2(r.revenue),
    matchedRevenue: r2(r.matchedRevenue),
    unmatched: { orders: r.unmatched.orders, revenue: r2(r.unmatched.revenue) },
    channels: r.channels.map((x) => row(x, false)),
    campaigns: r.campaigns.slice(0, 100).map((x) => row(x, true)),
    metaComparison: r.meta.map((m) => ({
      campaignId: m.campaignId,
      campaign: m.campaign,
      spend: r2(m.spend),
      metaReportedRevenue: r2(m.metaRevenue),
      metaReportedRoas: r4(m.metaRoas),
      pixelOrders: m.pixelOrders,
      pixelRevenue: r2(m.pixelRevenue),
      pixelRoas: r4(m.pixelRoas),
      pixelProfit: m.pixelProfit === null ? null : r2(m.pixelProfit),
    })),
    lastEventAt: data.pixel.lastEventAt?.toISOString() ?? null,
  };
}

/** The pixel journey of one order: `order` is a Shopify order id (number or gid) or its name (#1001). */
export async function orderJourneyApi(order: unknown) {
  const raw = typeof order === "string" || typeof order === "number" ? String(order).trim() : "";
  if (!raw || raw.length > 60) throw new ApiInputError("order must be a Shopify order id or name, e.g. 6101001 or #1001.");
  const orderId = await resolveOrderId(raw);
  if (!orderId) throw new ApiInputError(`No order ${raw} in this store.`);
  const settings = await getSettings();
  const { journey, lookbackDays } = await loadOrderJourney(orderId);
  return {
    orderId,
    currency: settings.currency,
    lookbackDays,
    matched: journey !== null,
    conversionAt: journey ? new Date(journey.conversionAt).toISOString() : null,
    touchpoints: (journey?.touchpoints ?? []).map((t, i) => ({
      start: new Date(t.start).toISOString(),
      end: new Date(t.end).toISOString(),
      channel: t.channel,
      channelName: CHANNEL_NAMES[t.channel],
      utmSource: t.utmSource,
      utmMedium: t.utmMedium,
      utmCampaign: t.utmCampaign,
      utmContent: t.utmContent,
      referrerHost: t.referrerHost,
      clickId: t.clickId,
      landingPath: t.landingPath,
      events: t.events.length,
      credit: Object.fromEntries(MODELS.map((m) => [m, journey!.revenueCents[m][i]! / 100])),
    })),
  };
}
