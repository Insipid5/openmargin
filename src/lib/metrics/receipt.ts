import { COST_SOURCE_LABEL, type ResolvedCost } from "./cogs";
import { orderCosts, type CostLine } from "./cost-rules";
import type { CostSettings, DayKey } from "./types";

export interface ReceiptOrder {
  name: string;
  day: DayKey;
  grossSales: number;
  discounts: number;
  shippingCharged: number;
  taxes: number;
  taxesIncluded: boolean;
  totalPrice: number;
  gateway: string | null;
  shippingMethod: string | null;
  weightGrams?: number | null;
  country?: string | null;
  channel?: string | null;
  carrier?: string | null;
  shippingOverride?: number | null;
}

export interface ReceiptLineItem {
  id: string;
  title: string;
  variantTitle: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  cost: ResolvedCost;
  refundedQuantity: number;
  /** Refunded units Shopify restocked; defaults to refundedQuantity. */
  restockedQuantity?: number;
}

export interface ReceiptRefund {
  day: DayKey;
  amount: number;
  tax: number;
}

export interface ReceiptLine {
  key: string;
  label: string;
  /** Signed amount: positive adds to profit, negative takes away. */
  value: number;
  detail?: string;
  kind: "add" | "subtract" | "subtotal";
  /** The cost rule that produced this line (cost rule lines only). */
  ruleId?: number | null;
}

export interface OrderReceipt {
  lines: ReceiptLine[];
  netRevenue: number;
  cogs: number;
  contributionBeforeAds: number;
  adShare: number;
  profitAfterAds: number;
  /** The cost lines with the rule behind each (shipping, packaging, pick fee, payment fee, channel fee). */
  costLines: CostLine[];
  /** Cost kinds where rules existed but none matched this order. */
  unmatched: string[];
}

const f2 = (n: number) => n.toFixed(2);

/**
 * Every step from gross sales to profit for one order. Refunds are counted against the
 * order here, whenever they were issued (the overview counts them on the day issued).
 * Ad spend is not attributed to orders: the order carries an even share of its day's
 * ad spend, which is labelled as an estimate. Fixed costs are left out.
 */
export function orderReceipt(
  order: ReceiptOrder,
  items: readonly ReceiptLineItem[],
  refunds: readonly ReceiptRefund[],
  s: CostSettings,
  day: { adSpend: number; orders: number },
): OrderReceipt {
  const lines: ReceiptLine[] = [];
  lines.push({ key: "gross", label: "Gross sales", value: order.grossSales, kind: "add", detail: `${items.reduce((n, l) => n + l.quantity, 0)} units` });
  if (order.discounts) lines.push({ key: "discounts", label: "Discounts", value: -order.discounts, kind: "subtract" });
  if (order.shippingCharged) lines.push({ key: "shippingCharged", label: "Shipping charged", value: order.shippingCharged, kind: "add", detail: order.shippingMethod ?? undefined });
  if (order.taxesIncluded && order.taxes) lines.push({ key: "vat", label: "Tax in prices", value: -order.taxes, kind: "subtract", detail: "Prices include tax; it is not revenue" });
  const refunded = refunds.reduce((n, r) => n + r.amount, 0);
  if (refunded) lines.push({ key: "refunds", label: "Refunds", value: -refunded, kind: "subtract", detail: refunds.map((r) => `${f2(r.amount)} on ${r.day}`).join(", ") });
  const netRevenue = order.grossSales - order.discounts + order.shippingCharged - (order.taxesIncluded ? order.taxes : 0) - refunded;
  lines.push({ key: "netRevenue", label: "Net revenue", value: netRevenue, kind: "subtotal" });

  let cogs = 0;
  for (const l of items) {
    const back = l.restockedQuantity ?? l.refundedQuantity;
    const kept = l.quantity - back;
    const c = l.cost.unitCost * kept;
    cogs += c;
    const source = COST_SOURCE_LABEL[l.cost.source] + (l.cost.effectiveFrom ? ` from ${l.cost.effectiveFrom}` : "");
    lines.push({
      key: `cogs:${l.id}`,
      label: `COGS: ${l.title}${l.variantTitle && l.variantTitle !== "Default Title" ? ` (${l.variantTitle})` : ""}`,
      value: -c,
      kind: "subtract",
      detail: `${kept} × ${f2(l.cost.unitCost)} (${source})${l.refundedQuantity ? `; ${l.refundedQuantity} refunded, ${back} restocked` : ""}`,
    });
  }

  const units = items.reduce((n, l) => n + l.quantity, 0);
  const costs = orderCosts({ ...order, units }, s);
  const ship = costs.shipping;
  const fee = costs.gatewayFee + costs.channelFee;
  const simple = costs.lines.every((l) => l.ruleId === null && l.source !== "override");
  if (simple) {
    // No cost rules apply: one shipping line and one fee line, as before rules existed.
    const shipLines = costs.lines.filter((l) => l.key.startsWith("shipping:"));
    lines.push({
      key: "shipping",
      label: "Shipping & fulfilment",
      value: -ship,
      kind: "subtract",
      detail: shipLines.map((l) => l.detail.replace(/ \(settings\)/g, "")).join(" + "),
    });
    const gw = costs.lines.find((l) => l.key === "fees:gateway")!;
    lines.push({ key: "fees", label: "Payment fee", value: -fee, kind: "subtract", detail: gw.detail.replace(" (settings)", "") });
  } else {
    for (const l of costs.lines) lines.push({ key: l.key, label: l.label, value: -l.amount, kind: "subtract", detail: l.detail, ruleId: l.ruleId });
  }

  const contributionBeforeAds = netRevenue - cogs - ship - fee;
  lines.push({ key: "contribution", label: "Contribution before ads", value: contributionBeforeAds, kind: "subtotal" });
  const adShare = day.orders > 0 ? day.adSpend / day.orders : 0;
  lines.push({
    key: "ads",
    label: "Ad spend share (estimate)",
    value: -adShare,
    kind: "subtract",
    detail: `${f2(day.adSpend)} spent on ${order.day} ÷ ${day.orders} orders that day`,
  });
  const profitAfterAds = contributionBeforeAds - adShare;
  lines.push({ key: "profit", label: "Profit after ads", value: profitAfterAds, kind: "subtotal", detail: "Before fixed costs" });
  return { lines, netRevenue, cogs, contributionBeforeAds, adShare, profitAfterAds, costLines: costs.lines, unmatched: costs.unmatched };
}
