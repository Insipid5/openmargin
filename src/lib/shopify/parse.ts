/**
 * Pure parsers for Shopify Admin GraphQL responses. They take the raw JSON
 * (as documented at shopify.dev) and return rows ready to upsert.
 */

interface MoneySet {
  shopMoney: { amount: string; currencyCode?: string };
}

interface Connection<T> {
  pageInfo?: { hasNextPage: boolean; endCursor: string | null };
  nodes: T[];
}

export interface ShopifyLineItemNode {
  id: string;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  quantity: number;
  product: { id: string } | null;
  variant: { id: string } | null;
  originalUnitPriceSet: MoneySet;
  totalDiscountSet: MoneySet | null;
  /** Gift cards sold are money owed, not sales (as in Shopify's reports); they count when redeemed. */
  isGiftCard?: boolean | null;
}

/** Lines that are sales: everything except gift cards sold. */
const isSale = (li: ShopifyLineItemNode) => !li.isGiftCard;

export interface ShopifyOrderNode {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  test: boolean;
  currencyCode: string;
  /** True when line prices include tax (common in the EU, UK, CH and AU). */
  taxesIncluded?: boolean;
  displayFinancialStatus: string | null;
  paymentGatewayNames: string[];
  subtotalPriceSet: MoneySet | null;
  totalDiscountsSet: MoneySet | null;
  totalShippingPriceSet: MoneySet | null;
  totalTaxSet: MoneySet | null;
  totalPriceSet: MoneySet;
  customer: { id: string; orders?: Connection<{ createdAt: string }> } | null;
  /** Grams, as a string (UnsignedInt64). */
  totalWeight?: string | number | null;
  sourceName?: string | null;
  app?: { name: string | null } | null;
  shippingAddress?: { countryCodeV2: string | null } | null;
  shippingLines: Connection<{ title: string; source?: string | null }>;
  transactions: { kind: string; status: string; gateway: string | null; fees?: { amount: { amount: string; currencyCode: string } }[] }[];
  lineItems: Connection<ShopifyLineItemNode>;
  refunds: { id: string }[];
}

export interface ShopifyRefundNode {
  id: string;
  createdAt: string;
  order: { id: string };
  totalRefundedSet: MoneySet;
  refundLineItems: Connection<{ quantity: number; restocked?: boolean | null; lineItem: { id: string; isGiftCard?: boolean | null }; subtotalSet?: MoneySet | null; totalTaxSet: MoneySet | null }>;
  refundShippingLines?: Connection<{ taxAmountSet: MoneySet | null }>;
}

export interface ShopifyVariantNode {
  id: string;
  title: string;
  sku: string | null;
  price: string;
  product: { id: string; title: string };
  inventoryItem: { unitCost: { amount: string } | null } | null;
}

export interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

const amount = (m: MoneySet | null | undefined) => (m ? Number(m.shopMoney.amount) || 0 : 0);

export type ParsedLine = {
  id: string;
  orderId: string;
  productId: string | null;
  variantId: string | null;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
};

export type ParsedRefund = {
  id: string;
  orderId: string;
  createdAt: Date;
  /** Money returned excluding tax: line items, shipping and any manual amount. */
  amount: number;
  /** Tax inside the refund (line items and shipping). */
  tax: number;
  lines: { lineId: string; quantity: number; restocked?: boolean }[];
};

export interface ParsedOrder {
  order: {
    id: string;
    name: string;
    createdAt: Date;
    updatedAt: Date;
    cancelledAt: Date | null;
    currency: string;
    customerId: string | null;
    financialStatus: string | null;
    gateway: string | null;
    shippingMethod: string | null;
    grossSales: number;
    discounts: number;
    shippingCharged: number;
    taxes: number;
    taxesIncluded: boolean;
    totalPrice: number;
    test: boolean;
    weightGrams: number | null;
    shipCountry: string | null;
    salesChannel: string | null;
    shippingCarrier: string | null;
    paymentFee: number | null;
  };
  lines: ParsedLine[];
  /** Line items beyond the first page; fetch them with ORDER_LINES_QUERY from this cursor. */
  moreLines: string | null;
  /** Refund IDs; details come from REFUNDS_QUERY. */
  refundIds: string[];
  refunds: ParsedRefund[];
  customer: { id: string; firstOrderAt: Date } | null;
}

/** Gateway of the first successful sale/capture, falling back to paymentGatewayNames. */
function primaryGateway(node: ShopifyOrderNode): string | null {
  const tx = node.transactions.find(
    (t) => (t.kind === "SALE" || t.kind === "CAPTURE" || t.kind === "AUTHORIZATION") && t.status === "SUCCESS",
  );
  return tx?.gateway ?? node.paymentGatewayNames[0] ?? null;
}

/**
 * Processing fees Shopify Payments charged on the order's successful sales and captures, in the
 * order's currency. Null when Shopify reports none (other gateways, or fees not read): the payment
 * fee then comes from cost rules or settings.
 */
export function actualPaymentFee(node: Pick<ShopifyOrderNode, "transactions" | "currencyCode">): number | null {
  let total = 0;
  let seen = false;
  for (const t of node.transactions) {
    if (!(t.kind === "SALE" || t.kind === "CAPTURE") || t.status !== "SUCCESS" || !t.fees?.length) continue;
    for (const f of t.fees) {
      if (f.amount.currencyCode !== node.currencyCode) return null;
      total += Number(f.amount.amount);
      seen = true;
    }
  }
  return seen && Number.isFinite(total) ? Math.round(total * 100) / 100 : null;
}

const SOURCE_NAMES: Record<string, string> = { web: "Online Store", pos: "Point of Sale", shopify_draft_order: "Draft Orders", iphone: "Shopify mobile", android: "Shopify mobile" };

/** The app that created the order ("Online Store", "TikTok", "Amazon"), else a readable sourceName. */
export function salesChannelOf(node: Pick<ShopifyOrderNode, "app" | "sourceName">): string | null {
  const app = node.app?.name?.trim();
  if (app) return app.slice(0, 80);
  const src = node.sourceName?.trim();
  if (!src) return null;
  return (SOURCE_NAMES[src] ?? src).slice(0, 80);
}

/** Carrier from the shipping line's source ("usps", "dhl-express"); "shopify" means a custom rate with no carrier. */
export function carrierOf(line: { source?: string | null } | undefined): string | null {
  const src = line?.source?.trim();
  if (!src || src.toLowerCase() === "shopify") return null;
  return src.slice(0, 80);
}

/** Shopify's totalWeight (grams, UnsignedInt64 as a string); null when absent. 0 counts as unknown only when the order has no shipping. */
export function weightOf(node: Pick<ShopifyOrderNode, "totalWeight">): number | null {
  if (node.totalWeight === undefined || node.totalWeight === null || node.totalWeight === "") return null;
  const n = Number(node.totalWeight);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export function parseLineItem(orderId: string, li: ShopifyLineItemNode): ParsedLine {
  return {
    id: li.id,
    orderId,
    productId: li.product?.id ?? null,
    variantId: li.variant?.id ?? null,
    title: li.title,
    variantTitle: li.variantTitle,
    sku: li.sku,
    quantity: li.quantity,
    unitPrice: amount(li.originalUnitPriceSet),
    discount: amount(li.totalDiscountSet),
  };
}

/** Gross sales of an order: original unit price × quantity over all lines (before discounts). */
export function grossSalesOf(lines: readonly ParsedLine[]): number {
  return round2(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));
}

export function parseOrder(node: ShopifyOrderNode): ParsedOrder {
  const lines = node.lineItems.nodes.filter(isSale).map((li) => parseLineItem(node.id, li));
  const firstOrder = node.customer?.orders?.nodes[0]?.createdAt ?? node.createdAt;
  const more = node.lineItems.pageInfo?.hasNextPage ? (node.lineItems.pageInfo.endCursor ?? null) : null;

  return {
    order: {
      id: node.id,
      name: node.name,
      createdAt: new Date(node.createdAt),
      updatedAt: new Date(node.updatedAt),
      cancelledAt: node.cancelledAt ? new Date(node.cancelledAt) : null,
      currency: node.currencyCode,
      customerId: node.customer?.id ?? null,
      financialStatus: node.displayFinancialStatus,
      gateway: primaryGateway(node),
      shippingMethod: node.shippingLines.nodes[0]?.title ?? null,
      grossSales: grossSalesOf(lines),
      discounts: amount(node.totalDiscountsSet),
      shippingCharged: amount(node.totalShippingPriceSet),
      taxes: amount(node.totalTaxSet),
      taxesIncluded: Boolean(node.taxesIncluded),
      totalPrice: amount(node.totalPriceSet),
      test: node.test,
      weightGrams: weightOf(node),
      shipCountry: node.shippingAddress?.countryCodeV2?.toUpperCase() ?? null,
      salesChannel: salesChannelOf(node),
      shippingCarrier: carrierOf(node.shippingLines.nodes[0]),
      paymentFee: actualPaymentFee(node),
    },
    lines,
    moreLines: more,
    refundIds: (node.refunds ?? []).map((r) => r.id),
    refunds: [],
    customer: node.customer ? { id: node.customer.id, firstOrderAt: new Date(firstOrder) } : null,
  };
}

/**
 * A refund split into its tax and non-tax parts. `totalRefundedSet` is the money
 * that went back to the customer (tax and shipping included); the tax refunded on
 * line items and shipping lines is subtracted so net revenue stays ex-tax.
 */
export function parseRefund(node: ShopifyRefundNode): ParsedRefund {
  const total = amount(node.totalRefundedSet);
  const lineTax = node.refundLineItems.nodes.reduce((s, n) => s + amount(n.totalTaxSet), 0);
  const shippingTax = (node.refundShippingLines?.nodes ?? []).reduce((s, n) => s + amount(n.taxAmountSet), 0);
  const tax = Math.min(total, round2(lineTax + shippingTax));
  // A refunded gift card was never counted as a sale, so it is not a refund of sales either.
  const giftCards = node.refundLineItems.nodes.filter((n) => n.lineItem.isGiftCard).reduce((s, n) => s + amount(n.subtotalSet ?? null), 0);
  return {
    id: node.id,
    orderId: node.order.id,
    createdAt: new Date(node.createdAt),
    amount: round2(Math.max(0, total - tax - giftCards)),
    tax,
    lines: node.refundLineItems.nodes.filter((n) => !n.lineItem.isGiftCard).map((n) => ({ lineId: n.lineItem.id, quantity: n.quantity, ...(typeof n.restocked === "boolean" ? { restocked: n.restocked } : {}) })),
  };
}

/** Raw refund nodes from a REFUNDS_QUERY response (skips IDs Shopify did not return). */
export function refundNodes(json: unknown): ShopifyRefundNode[] {
  const nodes = (json as { data?: { nodes?: (ShopifyRefundNode | null)[] } }).data?.nodes;
  if (!Array.isArray(nodes)) throw new Error("Shopify response has no data.nodes");
  return nodes.filter((n): n is ShopifyRefundNode => Boolean(n && n.id && n.order));
}

export function parseRefundsResponse(json: unknown): ParsedRefund[] {
  return refundNodes(json).map(parseRefund);
}

/** One page of a refund's further line items, from REFUND_LINES_QUERY. */
export function parseRefundLinesPage(json: unknown): ShopifyRefundNode["refundLineItems"] {
  const conn = (json as { data?: { node?: { refundLineItems?: ShopifyRefundNode["refundLineItems"] } | null } }).data?.node?.refundLineItems;
  if (!conn) throw new Error("Shopify response has no data.node.refundLineItems");
  return conn;
}

export function parseOrderLinesPage(json: unknown, orderId: string): { lines: ParsedLine[]; pageInfo: PageInfo } {
  const conn = (json as { data?: { order?: { lineItems?: Connection<ShopifyLineItemNode> } | null } }).data?.order?.lineItems;
  if (!conn) throw new Error("Shopify response has no data.order.lineItems");
  return {
    lines: conn.nodes.filter(isSale).map((li) => parseLineItem(orderId, li)),
    pageInfo: conn.pageInfo ?? { hasNextPage: false, endCursor: null },
  };
}

export function parseVariant(node: ShopifyVariantNode) {
  const cost = node.inventoryItem?.unitCost?.amount;
  return {
    product: { id: node.product.id, title: node.product.title },
    variant: {
      id: node.id,
      productId: node.product.id,
      title: node.title,
      sku: node.sku,
      price: Number(node.price) || 0,
      unitCost: cost === undefined || cost === null ? null : Number(cost),
    },
  };
}

export function parseOrdersPage(json: unknown): { orders: ParsedOrder[]; pageInfo: PageInfo } {
  const conn = (json as { data?: { orders?: Connection<ShopifyOrderNode> } }).data?.orders;
  if (!conn) throw new Error("Shopify response has no data.orders");
  return { orders: conn.nodes.map(parseOrder), pageInfo: conn.pageInfo ?? { hasNextPage: false, endCursor: null } };
}

export function parseVariantsPage(json: unknown) {
  const conn = (json as { data?: { productVariants?: Connection<ShopifyVariantNode> } }).data?.productVariants;
  if (!conn) throw new Error("Shopify response has no data.productVariants");
  return { variants: conn.nodes.map(parseVariant), pageInfo: conn.pageInfo ?? { hasNextPage: false, endCursor: null } };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Normalises "my-store", "my-store.myshopify.com" or "https://my-store.myshopify.com/" to the bare domain. */
export function normalizeShopDomain(input: string): string {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "");
  return host.includes(".") || host.includes(":") ? host : `${host}.myshopify.com`;
}

/** Only `<handle>.myshopify.com` is accepted: credentials are never sent to any other host. */
export function isShopDomain(host: string): boolean {
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(host);
}

/** Admin API scopes OpenMargin needs. */
export const REQUIRED_SHOPIFY_SCOPES = ["read_orders", "read_products", "read_inventory", "read_customers"] as const;

/**
 * Optional: lifts Shopify's 60-day order window. Shopify refuses it ("invalid scopes") until access
 * has been requested for the app, so it is a separate step and the app works without it.
 */
export const HISTORY_SCOPE = "read_all_orders";

/** Whether the granted scopes limit orders to Shopify's last 60 days. */
export function historyLimited(granted: readonly string[]): boolean {
  return !granted.map((s) => s.trim()).includes(HISTORY_SCOPE);
}

/** Warning shown on Connections while read_all_orders is missing. */
export const HISTORY_WARNING =
  "Only the last 60 days of orders: the app has no read_all_orders scope, so Shopify returns nothing older. Reports before that are empty and returning customers can look new. For the full history, request access to the Read all orders scope in the app's API access requests (Dev Dashboard), then add read_all_orders to the app version, release it, approve the update on the store and reconnect.";

/** Required scopes missing from a granted list. `write_x` implies `read_x`. */
export function missingScopes(granted: readonly string[], required: readonly string[] = REQUIRED_SHOPIFY_SCOPES): string[] {
  const have = new Set(granted.map((s) => s.trim()).filter(Boolean));
  return required.filter((s) => !have.has(s) && !(s.startsWith("read_") && have.has(`write_${s.slice(5)}`)));
}
