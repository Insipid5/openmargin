import type { AdChannel, AdFact, CostSettings, DayKey, DayPoint, OrderFact, RefundFact, Summary } from "./types";
import { daysBetween, eachDay, type DateRange } from "./dates";
import { expensesForRange, orderCosts, type DayBase } from "./cost-rules";

const DAYS_PER_MONTH = 365 / 12;

/** Divides, returning null instead of Infinity/NaN when the denominator is 0. */
export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

/** Relative change from `previous` to `current`; null when there is no baseline. */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Monthly fixed costs spread evenly over days (365/12 days per month). */
export function fixedCostsForDays(monthlyFixedCosts: number, days: number): number {
  return (monthlyFixedCosts / DAYS_PER_MONTH) * days;
}

type FeeOrder = Pick<OrderFact, "totalPrice" | "gateway"> & Partial<OrderFact>;
type ShipOrder = Pick<OrderFact, "shippingMethod" | "shippingCharged"> & Partial<OrderFact>;

/** Fills the fields cost rules read with neutral values, so the simple callers keep working. */
function ruleOrder(o: Partial<OrderFact>) {
  return { day: "", gateway: null, shippingMethod: null, shippingCharged: 0, totalPrice: 0, units: 0, ...o };
}

/**
 * Payment processing fee plus sales-channel commission: the matching cost rules, else the gateway's
 * override in settings, else the default rate. See src/lib/metrics/cost-rules.ts.
 */
export function paymentFee(order: FeeOrder, s: CostSettings): number {
  const c = orderCosts(ruleOrder(order), s);
  return c.gatewayFee + c.channelFee;
}

/** Carrier cost (imported, rule, rate per method, else what the customer paid) plus packaging, pick and fulfilment. */
export function shippingCost(order: ShipOrder, s: CostSettings): number {
  return orderCosts(ruleOrder(order), s).shipping;
}

/** Ad spend per channel and net revenue per day: what percentage expenses are taken of. */
export function dayBases(orders: readonly OrderFact[], refunds: readonly RefundFact[], ads: readonly AdFact[]): Map<DayKey, DayBase> {
  const m = new Map<DayKey, DayBase>();
  const get = (d: DayKey) => m.get(d) ?? m.set(d, { adSpend: {}, netRevenue: 0 }).get(d)!;
  for (const o of orders) get(o.day).netRevenue += o.grossSales - o.discounts + o.shippingCharged - (o.taxesIncluded ? o.taxes : 0);
  for (const r of refunds) get(r.day).netRevenue -= r.amount;
  for (const a of ads) {
    const b = get(a.day);
    const ch: AdChannel = a.channel ?? "meta";
    b.adSpend[ch] = (b.adSpend[ch] ?? 0) + a.spend;
  }
  return m;
}

/**
 * Store P&L for a set of orders, refunds and ad rows covering `days` days.
 *
 * net revenue        = gross sales − discounts − refunds + shipping charged, all excluding tax
 *                      (refunds are stored ex-tax; for tax-inclusive orders the tax inside
 *                      the prices is subtracted)
 * Shopify total sales = net revenue + taxes − refunded tax (shown for reconciliation)
 * contribution margin = net revenue − COGS − shipping cost − payment fees − ad spend
 * net profit          = contribution margin − fixed costs prorated per day
 */
export function summarize(
  orders: readonly OrderFact[],
  refunds: readonly RefundFact[],
  ads: readonly AdFact[],
  settings: CostSettings,
  /** The period's days, or the period itself (needed for dated expenses). */
  period: number | DateRange,
): Summary {
  const days = typeof period === "number" ? period : daysBetween(period.from, period.to);
  let grossSales = 0,
    discounts = 0,
    shippingRevenue = 0,
    taxes = 0,
    includedTax = 0,
    shipping = 0,
    cogs = 0,
    units = 0,
    paymentFees = 0,
    channelFees = 0,
    newCustomers = 0,
    newCustomerRevenue = 0;

  for (const o of orders) {
    grossSales += o.grossSales;
    discounts += o.discounts;
    shippingRevenue += o.shippingCharged;
    taxes += o.taxes;
    if (o.taxesIncluded) includedTax += o.taxes;
    const c = orderCosts(o, settings);
    shipping += c.shipping;
    cogs += o.cogs;
    units += o.units;
    paymentFees += c.gatewayFee + c.channelFee;
    channelFees += c.channelFee;
    if (o.isNewCustomer) {
      newCustomers += 1;
      newCustomerRevenue += o.grossSales - o.discounts + o.shippingCharged - (o.taxesIncluded ? o.taxes : 0);
    }
  }

  let refundTotal = 0,
    refundedTax = 0;
  for (const r of refunds) {
    refundTotal += r.amount;
    refundedTax += r.tax ?? 0;
    cogs -= r.cogsReversed;
    if (r.isNewCustomerOrder) newCustomerRevenue -= r.amount;
  }

  let adSpend = 0,
    metaSpend = 0,
    metaPurchaseValue = 0,
    platformPurchaseValue = 0;
  for (const a of ads) {
    adSpend += a.spend;
    platformPurchaseValue += a.purchaseValue;
    if ((a.channel ?? "meta") === "meta") {
      metaSpend += a.spend;
      metaPurchaseValue += a.purchaseValue;
    }
  }

  const count = orders.length;
  const netRevenue = grossSales - discounts - refundTotal + shippingRevenue - includedTax;
  const grossProfit = netRevenue - cogs;
  const contributionBeforeAds = grossProfit - shipping - paymentFees;
  const contributionMargin = contributionBeforeAds - adSpend;
  const expenses =
    typeof period === "number" || !settings.expenses?.length ? 0 : expensesForRange(settings.expenses, period.from, period.to, dayBases(orders, refunds, ads)).total;
  const fixedCosts = fixedCostsForDays(settings.monthlyFixedCosts, days) + expenses;
  const netProfit = contributionMargin - fixedCosts;

  return {
    orders: count,
    units,
    grossSales,
    discounts,
    refunds: refundTotal,
    shippingRevenue,
    taxes,
    includedTax,
    refundedTax,
    netRevenue,
    shopifyTotalSales: netRevenue + taxes - refundedTax,
    cogs,
    grossProfit,
    shippingCost: shipping,
    paymentFees,
    channelFees,
    adSpend,
    contributionMargin,
    fixedCosts,
    expenses,
    netProfit,
    margin: ratio(netProfit, netRevenue),
    contributionMarginRate: ratio(contributionMargin, netRevenue),
    blendedRoas: ratio(netRevenue, adSpend),
    mer: ratio(netRevenue, adSpend),
    adSpendShare: ratio(adSpend, netRevenue),
    contributionRateBeforeAds: ratio(contributionBeforeAds, netRevenue),
    breakEvenRoas: contributionBeforeAds > 0 ? netRevenue / contributionBeforeAds : null,
    fullBreakEvenMer: contributionBeforeAds - fixedCosts > 0 ? netRevenue / (contributionBeforeAds - fixedCosts) : null,
    // Like Shopify's AOV: (gross sales − discounts) ÷ orders, before shipping and tax.
    aov: ratio(grossSales - discounts - includedTax, count),
    newCustomers,
    returningOrders: count - newCustomers,
    newCustomerRevenue,
    cac: ratio(adSpend, newCustomers),
    ncRoas: ratio(newCustomerRevenue, adSpend),
    metaSpend,
    metaPurchaseValue,
    metaRoas: ratio(metaPurchaseValue, metaSpend),
    platformPurchaseValue,
  };
}

function groupByDay<T extends { day: DayKey }>(items: readonly T[]): Map<DayKey, T[]> {
  const map = new Map<DayKey, T[]>();
  for (const item of items) {
    const list = map.get(item.day);
    if (list) list.push(item);
    else map.set(item.day, [item]);
  }
  return map;
}

/** One point per day in [from, to], including days without any orders. */
export function dailySeries(
  orders: readonly OrderFact[],
  refunds: readonly RefundFact[],
  ads: readonly AdFact[],
  settings: CostSettings,
  from: DayKey,
  to: DayKey,
): DayPoint[] {
  const o = groupByDay(orders);
  const r = groupByDay(refunds);
  const a = groupByDay(ads);
  return eachDay(from, to).map((day) => {
    const s = summarize(o.get(day) ?? [], r.get(day) ?? [], a.get(day) ?? [], settings, { from: day, to: day });
    return {
      day,
      netRevenue: s.netRevenue,
      adSpend: s.adSpend,
      netProfit: s.netProfit,
      contributionMargin: s.contributionMargin,
      orders: s.orders,
    };
  });
}

export interface WaterfallStep {
  key: string;
  label: string;
  /** Shorter axis label for the desktop chart, where long labels touch. */
  short?: string;
  value: number;
  kind: "total" | "decrease" | "result";
}

/**
 * Revenue → net profit bridge for the P&L chart. The first bar is gross sales
 * plus the shipping customers paid; tax inside tax-inclusive prices is taken
 * out as its own step so the bars still add up to net profit.
 */
export function waterfall(s: Summary): WaterfallStep[] {
  return [
    { key: "gross", label: "Sales + shipping", short: "Sales", value: s.grossSales + s.shippingRevenue, kind: "total" },
    ...(s.includedTax > 0 ? [{ key: "vat", label: "Tax in prices", value: -s.includedTax, kind: "decrease" as const }] : []),
    { key: "discounts", label: "Discounts", value: -s.discounts, kind: "decrease" },
    { key: "refunds", label: "Refunds", value: -s.refunds, kind: "decrease" },
    { key: "cogs", label: "COGS", value: -s.cogs, kind: "decrease" },
    { key: "shipping", label: "Shipping", value: -s.shippingCost, kind: "decrease" },
    { key: "fees", label: s.channelFees ? "Payment & channel fees" : "Payment fees", value: -s.paymentFees, kind: "decrease" },
    { key: "ads", label: "Ad spend", value: -s.adSpend, kind: "decrease" },
    { key: "fixed", label: s.expenses ? "Fixed costs & expenses" : "Fixed costs", value: -s.fixedCosts, kind: "decrease" },
    { key: "profit", label: "Net profit", value: s.netProfit, kind: "result" },
  ];
}
