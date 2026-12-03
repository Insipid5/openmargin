import { addDays, monthKey } from "./dates";
import type { DayKey } from "./types";

export interface CustomerOrder {
  customerId: string;
  day: DayKey;
  /** The customer's first order day according to Shopify (customer.orders sorted by date). */
  firstOrderDay?: DayKey | null;
  /** Net revenue of the order after discounts and refunds. */
  netRevenue: number;
}

export const LTV_WINDOWS = [30, 60, 90] as const;
export type LtvWindow = (typeof LTV_WINDOWS)[number];

export interface CohortRow {
  /** `YYYY-MM` of the customers' first order. */
  cohort: string;
  customers: number;
  /** Average first-order value. */
  firstOrderValue: number;
  /** Average cumulative net revenue per customer within N days of their first order; null until every customer in the cohort has had N days. */
  ltv: Record<LtvWindow, number | null>;
  /** Share of customers with a second order within 90 days. */
  repeatRate90: number | null;
}

/**
 * LTV by first-order cohort month. A customer's first order day comes from
 * Shopify (`firstOrderDay`), falling back to the earliest order seen. Customers
 * whose first order is older than the synced history (`historyStart`) are left
 * out, because their early revenue is missing. Windows that have not fully
 * elapsed as of `asOf` are null.
 */
export function cohortLtv(orders: readonly CustomerOrder[], asOf: DayKey, historyStart?: DayKey): CohortRow[] {
  const byCustomer = new Map<string, CustomerOrder[]>();
  for (const o of orders) {
    const list = byCustomer.get(o.customerId);
    if (list) list.push(o);
    else byCustomer.set(o.customerId, [o]);
  }

  interface Acc {
    customers: number;
    first: number;
    totals: Record<LtvWindow, number>;
    repeat90: number;
    lastFirstDay: DayKey;
  }
  const cohorts = new Map<string, Acc>();

  for (const list of byCustomer.values()) {
    list.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const firstDay = list[0]!.firstOrderDay ?? list[0]!.day;
    if (historyStart && firstDay < historyStart) continue;
    // The first order itself should be in the list; if Shopify's date is earlier than anything synced, skip.
    if (firstDay < list[0]!.day) continue;
    const first = { ...list[0]!, day: firstDay };
    const key = monthKey(first.day);
    let acc = cohorts.get(key);
    if (!acc) {
      acc = { customers: 0, first: 0, totals: { 30: 0, 60: 0, 90: 0 }, repeat90: 0, lastFirstDay: first.day };
      cohorts.set(key, acc);
    }
    acc.customers += 1;
    acc.first += first.netRevenue;
    if (first.day > acc.lastFirstDay) acc.lastFirstDay = first.day;
    for (const w of LTV_WINDOWS) {
      const limit = addDays(first.day, w - 1);
      for (const o of list) if (o.day <= limit) acc.totals[w] += o.netRevenue;
    }
    const limit90 = addDays(first.day, 89);
    if (list.length > 1 && list[1]!.day <= limit90) acc.repeat90 += 1;
  }

  return [...cohorts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([cohort, acc]) => {
      const ltv = {} as Record<LtvWindow, number | null>;
      for (const w of LTV_WINDOWS) {
        const complete = addDays(acc.lastFirstDay, w - 1) <= asOf;
        ltv[w] = complete ? acc.totals[w] / acc.customers : null;
      }
      const complete90 = addDays(acc.lastFirstDay, 89) <= asOf;
      return {
        cohort,
        customers: acc.customers,
        firstOrderValue: acc.first / acc.customers,
        ltv,
        repeatRate90: complete90 ? acc.repeat90 / acc.customers : null,
      };
    });
}

/** LTV:CAC ratio; null when either side is unknown. */
export function ltvToCac(ltv: number | null, cac: number | null): number | null {
  if (ltv === null || cac === null || cac === 0) return null;
  return ltv / cac;
}
