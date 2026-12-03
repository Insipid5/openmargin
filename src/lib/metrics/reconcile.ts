import type { AdFact, DayKey, OrderFact, RefundFact } from "./types";

export interface ReconcileRow {
  day: DayKey;
  /** Our net revenue + tax collected − tax refunded. */
  ours: number;
  /** Shopify's order totals − refunds (money and tax). */
  shopify: number;
  /** shopify − ours. Tips, duties, gift-card or rounding differences end up here. */
  difference: number;
  /** Orders whose own total differs from our figures. */
  orderIds: string[];
}

/** What an order contributes to "net revenue + tax", before refunds. */
function ourOrderTotal(o: OrderFact): number {
  return o.grossSales - o.discounts + o.shippingCharged + (o.taxesIncluded ? 0 : o.taxes);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Days where our net revenue plus tax does not match Shopify's own order totals,
 * with the difference. Refunds are subtracted on both sides, so they never cause
 * a difference; anything left is money Shopify counts that we do not (or the reverse).
 */
export function reconcileDays(orders: readonly OrderFact[], refunds: readonly RefundFact[], tolerance = 0.01): ReconcileRow[] {
  const days = new Map<DayKey, { ours: number; shopify: number; orderIds: string[] }>();
  const get = (d: DayKey) => days.get(d) ?? days.set(d, { ours: 0, shopify: 0, orderIds: [] }).get(d)!;
  for (const o of orders) {
    const row = get(o.day);
    const ours = ourOrderTotal(o);
    row.ours += ours;
    row.shopify += o.totalPrice;
    if (Math.abs(o.totalPrice - ours) >= tolerance) row.orderIds.push(o.id);
  }
  for (const r of refunds) {
    const row = get(r.day);
    const back = r.amount + (r.tax ?? 0);
    row.ours -= back;
    row.shopify -= back;
  }
  return [...days.entries()]
    .map(([day, r]) => ({ day, ours: round2(r.ours), shopify: round2(r.shopify), difference: round2(r.shopify - r.ours), orderIds: r.orderIds }))
    .filter((r) => Math.abs(r.difference) >= tolerance)
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** Days with ad spend but no orders at all: spend with no store revenue to set it against (often missing order history). */
export function unmatchedSpend(orders: readonly OrderFact[], ads: readonly AdFact[]): { day: DayKey; spend: number }[] {
  const orderDays = new Set(orders.map((o) => o.day));
  const spend = new Map<DayKey, number>();
  for (const a of ads) if (!orderDays.has(a.day) && a.spend > 0) spend.set(a.day, (spend.get(a.day) ?? 0) + a.spend);
  return [...spend.entries()].map(([day, s]) => ({ day, spend: round2(s) })).sort((a, b) => (a.day < b.day ? 1 : -1));
}
