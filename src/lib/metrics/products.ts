import { ratio } from "./core";

export interface LineFact {
  /** Order the line belongs to; used to count orders per product for max CPA. Optional for old callers. */
  orderId?: string;
  productId: string;
  productTitle: string;
  variantId: string;
  variantTitle: string;
  quantity: number;
  /** Line revenue after line-level discounts. */
  netSales: number;
  cogs: number;
  refundedQuantity: number;
  /** Refunded units Shopify restocked: their COGS comes back. Defaults to refundedQuantity. */
  restockedQuantity?: number;
  /**
   * This line's share of its order's shipping, fulfilment and payment fee, split by
   * line revenue. Used for per-product break-even ROAS and max CPA. Defaults to 0.
   */
  orderCosts?: number;
}

export interface ProductStats {
  id: string;
  title: string;
  /** Units sold minus units refunded. */
  units: number;
  netSales: number;
  refunds: number;
  cogs: number;
  grossProfit: number;
  margin: number | null;
  refundRate: number | null;
  /** Orders containing this product (or variant). */
  orders: number;
  /** Share of order shipping, fulfilment and payment fees allocated to this product. */
  orderCosts: number;
  /** Gross profit − allocated shipping and fees: what is left to pay for ads. */
  contributionBeforeAds: number;
  /** Net sales after refunds ÷ contribution before ads. Ads below this ROAS lose money on this product. Null when the product does not cover its costs. */
  breakEvenRoas: number | null;
  /** Contribution before ads ÷ orders: the most one order with this product can cost to acquire. Null when ≤ 0. */
  maxCpa: number | null;
  variants: ProductStats[];
}

interface Acc {
  id: string;
  title: string;
  sold: number;
  refunded: number;
  netSales: number;
  refunds: number;
  cogs: number;
  orderCosts: number;
  orderIds: Set<string>;
  lines: number;
  children: Map<string, Acc>;
}

const newAcc = (id: string, title: string): Acc => ({
  id,
  title,
  sold: 0,
  refunded: 0,
  netSales: 0,
  refunds: 0,
  cogs: 0,
  orderCosts: 0,
  orderIds: new Set(),
  lines: 0,
  children: new Map(),
});

function addLine(acc: Acc, line: LineFact) {
  const unitNet = line.quantity === 0 ? 0 : line.netSales / line.quantity;
  const unitCogs = line.quantity === 0 ? 0 : line.cogs / line.quantity;
  acc.sold += line.quantity;
  acc.refunded += line.refundedQuantity;
  acc.netSales += line.netSales;
  acc.refunds += unitNet * line.refundedQuantity;
  acc.cogs += line.cogs - unitCogs * (line.restockedQuantity ?? line.refundedQuantity);
  acc.orderCosts += line.orderCosts ?? 0;
  acc.lines += 1;
  if (line.orderId) acc.orderIds.add(line.orderId);
}

/**
 * Break-even ROAS and max CPA for one product from its own margin:
 *   contribution before ads = net sales − refunds − COGS − allocated shipping and fees
 *   break-even ROAS         = (net sales − refunds) ÷ contribution before ads
 *   max CPA                 = contribution before ads ÷ orders
 * Both are null when the product does not earn anything to spend on ads.
 */
export function productBreakEven(p: { netSales: number; refunds: number; cogs: number; orderCosts: number; orders: number }) {
  const revenue = p.netSales - p.refunds;
  const contributionBeforeAds = revenue - p.cogs - p.orderCosts;
  return {
    contributionBeforeAds,
    breakEvenRoas: contributionBeforeAds > 0 && revenue > 0 ? revenue / contributionBeforeAds : null,
    maxCpa: contributionBeforeAds > 0 && p.orders > 0 ? contributionBeforeAds / p.orders : null,
  };
}

function toStats(acc: Acc): ProductStats {
  const grossProfit = acc.netSales - acc.refunds - acc.cogs;
  // Without order ids (old callers) every line counts as its own order.
  const orders = acc.orderIds.size || acc.lines;
  return {
    id: acc.id,
    title: acc.title,
    units: acc.sold - acc.refunded,
    netSales: acc.netSales,
    refunds: acc.refunds,
    cogs: acc.cogs,
    grossProfit,
    margin: ratio(grossProfit, acc.netSales - acc.refunds),
    refundRate: ratio(acc.refunded, acc.sold),
    orders,
    orderCosts: acc.orderCosts,
    ...productBreakEven({ netSales: acc.netSales, refunds: acc.refunds, cogs: acc.cogs, orderCosts: acc.orderCosts, orders }),
    variants: sortByProfit([...acc.children.values()].map(toStats)),
  };
}

const sortByProfit = (rows: ProductStats[]) => rows.sort((a, b) => b.grossProfit - a.grossProfit);

/**
 * Profit per product and variant: net sales − refunded sales − COGS. Refunded
 * units Shopify restocked get their COGS back. Sorted by gross profit.
 */
export function productProfit(lines: readonly LineFact[]): ProductStats[] {
  const products = new Map<string, Acc>();
  for (const line of lines) {
    let product = products.get(line.productId);
    if (!product) products.set(line.productId, (product = newAcc(line.productId, line.productTitle)));
    let variant = product.children.get(line.variantId);
    if (!variant) product.children.set(line.variantId, (variant = newAcc(line.variantId, line.variantTitle)));
    addLine(product, line);
    addLine(variant, line);
  }
  return sortByProfit([...products.values()].map(toStats));
}

/**
 * Splits each order's shipping, fulfilment and payment fee over its lines by line
 * revenue (lines with no revenue split it evenly). Returns one amount per line, in order.
 */
export function allocateOrderCosts(lineRevenue: readonly number[], orderCost: number): number[] {
  if (lineRevenue.length === 0) return [];
  const total = lineRevenue.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return lineRevenue.map(() => orderCost / lineRevenue.length);
  return lineRevenue.map((v) => (orderCost * Math.max(0, v)) / total);
}

/**
 * Why the Products page's net product sales differ from the Overview's net revenue for the same days:
 * product sales are line revenue (after discounts, without tax) of orders PLACED in the range, before
 * refunds and without shipping; net revenue subtracts refunds ISSUED in the range and adds shipping
 * charged. `other` is what is left (orders without line items, rounding), normally zero.
 */
export function netSalesBridge(p: { netSales: number; refundsIssued: number; shippingCharged: number; netRevenue: number }) {
  const explained = p.netSales - p.refundsIssued + p.shippingCharged;
  const other = Math.round((p.netRevenue - explained) * 100) / 100;
  return { refundsIssued: p.refundsIssued, shippingCharged: p.shippingCharged, other, netRevenue: p.netRevenue };
}
