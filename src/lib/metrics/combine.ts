import { ratio } from "./core";
import type { DayPoint, Summary } from "./types";

/*
 * The combined "All stores" view. Each store keeps its own currency; for the
 * combined numbers every money amount is multiplied by that store's rate into the
 * reporting currency and then added up. Ratios (MER, margin, break-even, CAC …)
 * are worked out again from the converted totals, never averaged.
 */

const MONEY_FIELDS = [
  "grossSales",
  "discounts",
  "refunds",
  "shippingRevenue",
  "taxes",
  "includedTax",
  "refundedTax",
  "netRevenue",
  "shopifyTotalSales",
  "cogs",
  "grossProfit",
  "shippingCost",
  "paymentFees",
  "channelFees",
  "adSpend",
  "contributionMargin",
  "fixedCosts",
  "expenses",
  "netProfit",
  "newCustomerRevenue",
  "metaSpend",
  "metaPurchaseValue",
  "platformPurchaseValue",
] as const satisfies readonly (keyof Summary)[];

const COUNT_FIELDS = ["orders", "units", "newCustomers", "returningOrders"] as const satisfies readonly (keyof Summary)[];

/** Several stores' summaries, each with its rate into the reporting currency, as one summary in that currency. */
export function combineSummaries(parts: readonly { summary: Summary; rate: number }[]): Summary {
  const t = {} as Record<(typeof MONEY_FIELDS)[number] | (typeof COUNT_FIELDS)[number], number>;
  for (const k of MONEY_FIELDS) t[k] = parts.reduce((n, p) => n + p.summary[k] * p.rate, 0);
  for (const k of COUNT_FIELDS) t[k] = parts.reduce((n, p) => n + p.summary[k], 0);
  const contributionBeforeAds = t.grossProfit - t.shippingCost - t.paymentFees;
  return {
    ...t,
    margin: ratio(t.netProfit, t.netRevenue),
    contributionMarginRate: ratio(t.contributionMargin, t.netRevenue),
    blendedRoas: ratio(t.netRevenue, t.adSpend),
    mer: ratio(t.netRevenue, t.adSpend),
    adSpendShare: ratio(t.adSpend, t.netRevenue),
    contributionRateBeforeAds: ratio(contributionBeforeAds, t.netRevenue),
    breakEvenRoas: contributionBeforeAds > 0 ? t.netRevenue / contributionBeforeAds : null,
    fullBreakEvenMer: contributionBeforeAds - t.fixedCosts > 0 ? t.netRevenue / (contributionBeforeAds - t.fixedCosts) : null,
    aov: ratio(t.grossSales - t.discounts - t.includedTax, t.orders),
    cac: ratio(t.adSpend, t.newCustomers),
    ncRoas: ratio(t.newCustomerRevenue, t.adSpend),
    metaRoas: ratio(t.metaPurchaseValue, t.metaSpend),
  };
}

/** Daily series of several stores added up day by day in the reporting currency. */
export function combineSeries(parts: readonly { series: readonly DayPoint[]; rate: number }[]): DayPoint[] {
  const byDay = new Map<string, DayPoint>();
  for (const { series, rate } of parts) {
    for (const p of series) {
      const d = byDay.get(p.day) ?? { day: p.day, netRevenue: 0, adSpend: 0, netProfit: 0, contributionMargin: 0, orders: 0 };
      d.netRevenue += p.netRevenue * rate;
      d.adSpend += p.adSpend * rate;
      d.netProfit += p.netProfit * rate;
      d.contributionMargin += p.contributionMargin * rate;
      d.orders += p.orders;
      byDay.set(p.day, d);
    }
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/* ------------------------------------------------------------------ rates */

/** Exchange rates as stored: the value of 1 unit of each currency in `base`. */
export interface FxTable {
  base: string | null;
  rates: Record<string, number>;
}

/** Rate from `currency` into `reporting`, or null when none is set (or the rates are quoted in another currency). */
export function rateInto(currency: string, reporting: string, table: FxTable): number | null {
  if (currency === reporting) return 1;
  if (table.base !== reporting) return null;
  const r = table.rates[currency];
  return typeof r === "number" && Number.isFinite(r) && r > 0 ? r : null;
}

/**
 * Reads the ECB's daily reference rates (eurofxref-daily.xml): 1 EUR = rate × currency.
 * Returns the reference date and the rates with EUR itself as 1.
 */
export function parseEcbDaily(xml: string): { date: string; perEur: Record<string, number> } {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) throw new Error("The ECB response has no reference date.");
  const perEur: Record<string, number> = { EUR: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) {
    const rate = Number(m[2]);
    if (Number.isFinite(rate) && rate > 0) perEur[m[1]!] = rate;
  }
  if (Object.keys(perEur).length < 5) throw new Error("The ECB response has too few rates.");
  return { date, perEur };
}

/** Cross rates from the ECB table: the value of 1 unit of each currency in `reporting`. Currencies the ECB does not quote are left out. */
export function crossRates(perEur: Record<string, number>, reporting: string, currencies: readonly string[]): Record<string, number> {
  const rep = perEur[reporting];
  const out: Record<string, number> = {};
  if (!rep) return out;
  for (const c of currencies) {
    if (c === reporting) continue;
    const per = perEur[c];
    if (per) out[c] = Math.round((rep / per) * 1e6) / 1e6;
  }
  return out;
}
