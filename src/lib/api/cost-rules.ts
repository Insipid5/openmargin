import "server-only";
import { plainRows, quickbooksRows, xeroRows } from "@/lib/accounting";
import { ApiInputError } from "@/lib/api/service";
import { costRulesOverview, last30, monthlyPnl, unmatchedCostOrders } from "@/lib/cost-rules-data";
import { storeToday } from "@/lib/data";

/*
 * Cost rules and the monthly P&L for /api/v1 and the MCP tools. Read-only, through the
 * session- or token-checked loaders. Rule amounts are in the store currency (cents / 100).
 */

export async function costRulesApi() {
  const [{ settings, rules, expenses, overrides }, range] = await Promise.all([costRulesOverview(), last30()]);
  const health = await unmatchedCostOrders(range);
  return {
    currency: settings.currency,
    precedence: "per-order imported shipping cost > matching rule (priority asc, more conditions, later effectiveFrom, lower id) > simple settings",
    rules: rules.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      priority: r.priority,
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
      countries: r.countries,
      methods: r.methods,
      channels: r.channels,
      gateways: r.gateways,
      minKg: r.minGrams === null ? null : r.minGrams / 1000,
      maxKg: r.maxGrams === null ? null : r.maxGrams / 1000,
      fixed: r.fixedCents / 100,
      perKg: r.perKgCents / 100,
      perItem: r.perItemCents / 100,
      percent: r.percent,
    })),
    expenses: expenses.map((e) => ({ ...e })),
    simpleSettings: {
      paymentFeePercent: settings.paymentFeePercent,
      paymentFeeFixed: settings.paymentFeeFixed,
      gatewayFees: settings.gatewayFees,
      shippingRates: settings.shippingRates,
      shippingCostFromCharged: settings.shippingCostFromCharged,
      fulfilmentCostPerOrder: settings.fulfilmentCostPerOrder,
      monthlyFixedCosts: settings.monthlyFixedCosts,
    },
    importedShippingCosts: overrides,
    last30Days: {
      range: health.range,
      orders: health.orders,
      unmatched: health.byKind.map((k) => ({ kind: k.kind, orders: k.count, examples: k.samples.map((x) => x.name) })),
      ordersWithoutWeight: health.missingWeight,
      ordersWithoutCountry: health.missingCountry,
    },
  };
}

/** "YYYY-MM"; default: the last complete month. */
export async function pnlMonth(input: unknown): Promise<string> {
  if (input === undefined || input === null || input === "") {
    const today = await storeToday();
    const [y, m] = today.split("-").map(Number);
    const prev = m === 1 ? `${y! - 1}-12` : `${y}-${String(m! - 1).padStart(2, "0")}`;
    return prev;
  }
  const s = String(input);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new ApiInputError("month must be YYYY-MM");
  return s;
}

export async function pnlApi(month: string) {
  try {
    return await monthlyPnl(month);
  } catch (err) {
    throw new ApiInputError(err instanceof Error ? err.message : "Invalid month");
  }
}

export const PNL_FORMATS = ["plain", "quickbooks", "xero"] as const;
export type PnlFormat = (typeof PNL_FORMATS)[number];

export async function pnlCsvRows(month: string, format: PnlFormat, taxRate?: string) {
  const p = await pnlApi(month);
  return { pnl: p, rows: format === "quickbooks" ? quickbooksRows(p) : format === "xero" ? xeroRows(p, taxRate?.slice(0, 40) || undefined) : plainRows(p) };
}
