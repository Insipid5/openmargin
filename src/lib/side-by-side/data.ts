import "server-only";
import { unmatchedCostOrders } from "@/lib/cost-rules-data";
import { costSettings, loadPeriodFacts, variantsWithoutCost } from "@/lib/data";
import { CHANNEL_LABEL } from "@/lib/ad-spend";
import { daysBetween, eachDay, summarize } from "@/lib/metrics";
import { compareDays, parseTheirFile, type ColumnMap, type Comparison, type OurDay, type Tolerance } from "./compare";
import type { DateOrder } from "@/lib/switch/parse";

const MAX_DAYS = 400;

/** OpenMargin's own numbers per day, with the lines other tools report. */
export async function ourDays(from: string, to: string): Promise<{ days: OurDay[]; timezone: string; currency: string; channels: string[] }> {
  const { current, settings } = await loadPeriodFacts({ from, to });
  const costs = costSettings(settings);
  const group = <T extends { day: string }>(xs: readonly T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) (m.get(x.day) ?? m.set(x.day, []).get(x.day)!).push(x);
    return m;
  };
  const o = group(current.orders);
  const r = group(current.refunds);
  const a = group(current.ads);
  const days = eachDay(from, to).map((day) => {
    const s = summarize(o.get(day) ?? [], r.get(day) ?? [], a.get(day) ?? [], costs, { from: day, to: day });
    return {
      date: day,
      orders: s.orders,
      grossSales: s.grossSales,
      discounts: s.discounts,
      refunds: s.refunds,
      netSales: s.grossSales - s.discounts - s.refunds,
      shippingRevenue: s.shippingRevenue,
      taxes: s.taxes,
      netRevenue: s.netRevenue,
      totalSales: s.shopifyTotalSales,
      cogs: s.cogs,
      shippingCost: s.shippingCost,
      paymentFees: s.paymentFees,
      adSpend: s.adSpend,
      netProfit: s.netProfit,
    } satisfies OurDay;
  });
  const channels = [...new Set(current.ads.map((x) => x.channel ?? "meta"))].map((c) => CHANNEL_LABEL[c as keyof typeof CHANNEL_LABEL] ?? c);
  return { days, timezone: settings.timezone, currency: settings.currency, channels };
}

export interface SideBySideInput {
  text: string;
  map?: ColumnMap;
  dateOrder?: DateOrder;
  tolerance?: Tolerance;
}

export interface SideBySideResult {
  comparison: Comparison | null;
  map: ColumnMap;
  headers: string[];
  currency: string;
  skipped: { line: number; reason: string }[];
  message?: string;
}

/** Reads their file, loads our numbers for the same days and compares them. */
export async function runSideBySide(input: SideBySideInput): Promise<SideBySideResult> {
  const parsed = parseTheirFile(input.text, input.map, input.dateOrder);
  const base = { map: parsed.map, headers: parsed.table.headers, skipped: parsed.skipped.slice(0, 50) };
  const dates = [...parsed.days.keys()].sort();
  if (!parsed.map.date) return { ...base, comparison: null, currency: "", message: "No date column found. Pick the column that holds the day." };
  if (!dates.length) return { ...base, comparison: null, currency: "", message: "No rows with a date were found in this file." };
  let from = dates[0]!;
  const to = dates[dates.length - 1]!;
  if (daysBetween(from, to) > MAX_DAYS) from = eachDay(from, to).slice(-MAX_DAYS)[0]!;
  const [ours, missing, unmatched] = await Promise.all([ourDays(from, to), variantsWithoutCost(Math.max(30, daysBetween(from, to))), unmatchedCostOrders({ from, to })]);
  const shipping = unmatched.byKind.find((k) => k.kind === "shipping")?.count ?? 0;
  const comparison = compareDays(
    ours.days,
    parsed.days,
    { timezone: ours.timezone, variantsWithoutCost: missing.filter((v) => v.units > 0).length, unmatchedShippingOrders: shipping, channels: ours.channels },
    input.tolerance,
  );
  return { ...base, comparison, currency: ours.currency };
}
