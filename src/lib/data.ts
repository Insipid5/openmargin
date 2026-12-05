import "server-only";
import { restockedQuantity } from "@/lib/metrics/restock";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, min, or, sql, type AnyColumn } from "drizzle-orm";
import { cache } from "react";
import { isDemo } from "@/lib/auth";
import { currentStore, currentStoreId } from "@/lib/stores";
import { getDb, type Db } from "@/db";
import { unitCostSql } from "@/db/cost-sql";
import {
  adCampaignSpend,
  adInsights,
  ALERT_KINDS,
  alertRules,
  apiTokens,
  cogsLedger,
  connections,
  costRules,
  expenses as expensesTable,
  orderCostOverrides,
  customers,
  manualAdSpend,
  notificationChannels,
  notificationLog,
  orderLines,
  orders,
  products,
  refunds,
  settings,
  syncRuns,
  variants,
} from "@/db/schema";
import { withCampaigns } from "@/lib/ad-spend";
import {
  addDays,
  allocateOrderCosts,
  costOnDate,
  paymentFee,
  previousRange,
  shippingCost,
  toDayKey,
  type AdFact,
  type CostSettings,
  type CustomerOrder,
  type CostRule,
  type DateRange,
  type Expense,
  type LineFact,
  type OrderFact,
  type RefundFact,
} from "@/lib/metrics";

export type StoreSettings = typeof settings.$inferSelect & {
  /** The store's cost rules and expenses (src/lib/metrics/cost-rules.ts). */
  costRules: CostRule[];
  expenses: Expense[];
};

/** Rows of cost_rules as the rule engine's type. */
export function toCostRule(r: typeof costRules.$inferSelect): CostRule {
  return {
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
    minGrams: r.minGrams,
    maxGrams: r.maxGrams,
    fixedCents: r.fixedCents,
    perKgCents: r.perKgCents,
    perItemCents: r.perItemCents,
    percent: Number(r.percent),
  };
}

export function toExpense(e: typeof expensesTable.$inferSelect): Expense {
  return {
    id: e.id,
    name: e.name,
    kind: e.kind,
    amount: e.amount,
    percent: Number(e.percent),
    recurrence: e.recurrence,
    startDate: e.startDate,
    endDate: e.endDate,
    channel: (e.channel as Expense["channel"]) ?? null,
  };
}

/** Cost rules and expenses of one store. No access check: callers pass a checked store. */
export async function costRulesFor(db: Db, storeId: number): Promise<{ costRules: CostRule[]; expenses: Expense[] }> {
  const [rules, exp] = await Promise.all([
    db.select().from(costRules).where(eq(costRules.storeId, storeId)).orderBy(asc(costRules.kind), asc(costRules.priority), asc(costRules.id)),
    db.select().from(expensesTable).where(eq(expensesTable.storeId, storeId)).orderBy(asc(expensesTable.startDate), asc(expensesTable.id)),
  ]);
  return { costRules: rules.map(toCostRule), expenses: exp.map(toExpense) };
}

/*
 * Every exported loader starts with `await currentStoreId()`, which requires a
 * viewer (session, API token or cron) and returns only a store that viewer may see.
 * Pages also check, but the loaders are the last line of defence: Next can render
 * a page segment without its layout (RSC requests), so no data may be read without
 * a session, and every query is filtered by that store.
 */

/** The settings row of one store, created with defaults on first use. No access check: callers pass a checked store. */
export const settingsFor = cache(async (storeId: number): Promise<StoreSettings> => {
  const db = await getDb();
  const [[found], rules] = await Promise.all([db.select().from(settings).where(eq(settings.id, storeId)), costRulesFor(db, storeId)]);
  let row = found;
  if (!row) {
    const [created] = await db.insert(settings).values({ id: storeId }).onConflictDoNothing().returning();
    row = created ?? (await db.select().from(settings).where(eq(settings.id, storeId)))[0]!;
  }
  return { ...row, ...rules };
});

export async function getSettings(): Promise<StoreSettings> {
  return settingsFor(await currentStoreId());
}

export function costSettings(s: StoreSettings): CostSettings {
  return {
    paymentFeePercent: s.paymentFeePercent,
    paymentFeeFixed: s.paymentFeeFixed,
    gatewayFees: s.gatewayFees,
    fulfilmentCostPerOrder: s.fulfilmentCostPerOrder,
    shippingRates: s.shippingRates,
    shippingCostFromCharged: s.shippingCostFromCharged,
    monthlyFixedCosts: s.monthlyFixedCosts,
    rules: s.costRules ?? [],
    expenses: s.expenses ?? [],
  };
}

/** Today in the store's timezone. */
export async function storeToday(): Promise<string> {
  const s = await getSettings();
  return toDayKey(new Date(), s.timezone);
}

/** UTC bounds wide enough to contain every instant of [from, to] in any timezone. */
function utcBounds(range: DateRange): [Date, Date] {
  return [new Date(`${addDays(range.from, -1)}T00:00:00Z`), new Date(`${addDays(range.to, 2)}T00:00:00Z`)];
}

const liveOrder = (storeId: number) => and(eq(orders.storeId, storeId), eq(orders.test, false), isNull(orders.cancelledAt));
/** Join condition for two store tables: same store and matching id. */
const joinOn = (a: { storeId: AnyColumn }, b: { storeId: AnyColumn }, left: AnyColumn, right: AnyColumn) => and(eq(a.storeId, b.storeId), eq(left, right));

export type OrderRow = OrderFact & { name: string; createdAt: Date };

async function loadOrders(db: Db, storeId: number, range: DateRange, s: StoreSettings): Promise<OrderRow[]> {
  const [lo, hi] = utcBounds(range);
  const rows = await db
    .select({
      id: orders.id,
      name: orders.name,
      createdAt: orders.createdAt,
      customerId: orders.customerId,
      firstOrderAt: customers.firstOrderAt,
      grossSales: orders.grossSales,
      discounts: orders.discounts,
      shippingCharged: orders.shippingCharged,
      taxes: orders.taxes,
      taxesIncluded: orders.taxesIncluded,
      totalPrice: orders.totalPrice,
      gateway: orders.gateway,
      shippingMethod: orders.shippingMethod,
      weightGrams: orders.weightGrams,
      country: orders.shipCountry,
      channel: orders.salesChannel,
      carrier: orders.shippingCarrier,
      actualPaymentFee: orders.paymentFee,
      shippingOverride: orderCostOverrides.shippingCost,
      cogs: sql<string>`coalesce(sum(${orderLines.quantity} * ${unitCostSql(s.defaultCogsPercent, s.timezone)}), 0)`,
      units: sql<string>`coalesce(sum(${orderLines.quantity}), 0)`,
    })
    .from(orders)
    .leftJoin(orderLines, joinOn(orderLines, orders, orderLines.orderId, orders.id))
    .leftJoin(variants, joinOn(variants, orderLines, variants.id, orderLines.variantId))
    .leftJoin(customers, joinOn(customers, orders, customers.id, orders.customerId))
    .leftJoin(orderCostOverrides, joinOn(orderCostOverrides, orders, orderCostOverrides.orderId, orders.id))
    .where(and(liveOrder(storeId), gte(orders.createdAt, lo), lt(orders.createdAt, hi)))
    .groupBy(orders.storeId, orders.id, customers.firstOrderAt, orderCostOverrides.shippingCost);

  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt,
      day: toDayKey(r.createdAt, s.timezone),
      customerId: r.customerId,
      isNewCustomer: r.firstOrderAt !== null && r.createdAt.getTime() <= r.firstOrderAt.getTime(),
      grossSales: r.grossSales,
      discounts: r.discounts,
      shippingCharged: r.shippingCharged,
      taxes: r.taxes,
      taxesIncluded: r.taxesIncluded,
      totalPrice: r.totalPrice,
      gateway: r.gateway,
      shippingMethod: r.shippingMethod,
      weightGrams: r.weightGrams,
      country: r.country,
      channel: r.channel,
      carrier: r.carrier,
      actualPaymentFee: r.actualPaymentFee,
      shippingOverride: r.shippingOverride === null ? null : Number(r.shippingOverride),
      cogs: Number(r.cogs),
      units: Number(r.units),
    }))
    .filter((o) => o.day >= range.from && o.day <= range.to);
}

/** Unit cost of every order line a refund restocks (the COGS a refund reverses). */
async function refundedLineCosts(db: Db, storeId: number, s: StoreSettings, rows: readonly { lines: { lineId: string }[] }[]): Promise<Map<string, number>> {
  const lineIds = [...new Set(rows.flatMap((r) => r.lines.map((l) => l.lineId)))];
  const unitCosts = new Map<string, number>();
  for (const ids of chunked(lineIds, 2000)) {
    const costs = await db
      .select({ id: orderLines.id, cost: unitCostSql(s.defaultCogsPercent, s.timezone) })
      .from(orderLines)
      .innerJoin(orders, joinOn(orders, orderLines, orders.id, orderLines.orderId))
      .leftJoin(variants, joinOn(variants, orderLines, variants.id, orderLines.variantId))
      .where(and(eq(orderLines.storeId, storeId), inArray(orderLines.id, ids)));
    for (const c of costs) unitCosts.set(c.id, Number(c.cost));
  }
  return unitCosts;
}

/** Every refund of these orders, whenever it happened: amount (ex-tax) and the COGS it reverses, per order. */
async function refundsByOrder(db: Db, storeId: number, s: StoreSettings, orderIds: readonly string[]): Promise<Map<string, { amount: number; cogsReversed: number }>> {
  const rows: { orderId: string; amount: number; lines: { lineId: string; quantity: number; restocked?: boolean }[] }[] = [];
  for (const ids of chunked([...orderIds], 2000)) {
    rows.push(...(await db.select({ orderId: refunds.orderId, amount: refunds.amount, lines: refunds.lines }).from(refunds).where(and(eq(refunds.storeId, storeId), inArray(refunds.orderId, ids)))));
  }
  const unitCosts = await refundedLineCosts(db, storeId, s, rows);
  const out = new Map<string, { amount: number; cogsReversed: number }>();
  for (const r of rows) {
    const t = out.get(r.orderId) ?? { amount: 0, cogsReversed: 0 };
    t.amount += r.amount;
    t.cogsReversed += r.lines.reduce((sum, l) => sum + (unitCosts.get(l.lineId) ?? 0) * restockedQuantity(l), 0);
    out.set(r.orderId, t);
  }
  return out;
}

async function loadRefunds(db: Db, storeId: number, range: DateRange, s: StoreSettings): Promise<RefundFact[]> {
  const [lo, hi] = utcBounds(range);
  const rows = await db
    .select({
      id: refunds.id,
      orderId: refunds.orderId,
      createdAt: refunds.createdAt,
      amount: refunds.amount,
      tax: refunds.tax,
      lines: refunds.lines,
      orderCreatedAt: orders.createdAt,
      firstOrderAt: customers.firstOrderAt,
    })
    .from(refunds)
    .innerJoin(orders, joinOn(orders, refunds, orders.id, refunds.orderId))
    .leftJoin(customers, joinOn(customers, orders, customers.id, orders.customerId))
    .where(and(liveOrder(storeId), eq(refunds.storeId, storeId), gte(refunds.createdAt, lo), lt(refunds.createdAt, hi)));
  const inRange = rows
    .map((r) => ({ ...r, day: toDayKey(r.createdAt, s.timezone) }))
    .filter((r) => r.day >= range.from && r.day <= range.to);

  const unitCosts = await refundedLineCosts(db, storeId, s, inRange);

  return inRange.map((r) => ({
    day: r.day,
    orderId: r.orderId,
    amount: r.amount,
    tax: r.tax,
    isNewCustomerOrder: r.firstOrderAt !== null && r.orderCreatedAt.getTime() <= r.firstOrderAt.getTime(),
    cogsReversed: r.lines.reduce((sum, l) => sum + (unitCosts.get(l.lineId) ?? 0) * restockedQuantity(l), 0),
  }));
}

/** Meta ad rows plus manual spend for other channels, as one list of ad facts. */
async function loadAds(db: Db, storeId: number, range: DateRange): Promise<AdFact[]> {
  const [rows, manual] = await Promise.all([
    db
      .select()
      .from(adInsights)
      .where(and(eq(adInsights.storeId, storeId), gte(adInsights.date, range.from), sql`${adInsights.date} <= ${range.to}`)),
    db
      .select()
      .from(manualAdSpend)
      .where(and(eq(manualAdSpend.storeId, storeId), gte(manualAdSpend.date, range.from), sql`${manualAdSpend.date} <= ${range.to}`)),
  ]);
  const campaigns = await db
    .select()
    .from(adCampaignSpend)
    .where(and(eq(adCampaignSpend.storeId, storeId), gte(adCampaignSpend.date, range.from), sql`${adCampaignSpend.date} <= ${range.to}`));
  return [...rows.map(({ date, ...r }) => ({ ...r, day: date, channel: "meta" as const })), ...withCampaigns(manual, campaigns)];
}

export interface Facts {
  orders: OrderRow[];
  refunds: RefundFact[];
  ads: AdFact[];
}

/** Orders, refunds and ad rows for `range` and the period before it, in one round trip each. */
export async function loadPeriodFacts(range: DateRange): Promise<{ current: Facts; previous: Facts; settings: StoreSettings }> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const prev = previousRange(range);
  const whole = { from: prev.from, to: range.to };
  const [o, r, a] = await Promise.all([loadOrders(db, storeId, whole, s), loadRefunds(db, storeId, whole, s), loadAds(db, storeId, whole)]);
  const split = <T extends { day: string }>(items: T[]) => ({
    cur: items.filter((x) => x.day >= range.from),
    prev: items.filter((x) => x.day < range.from),
  });
  const so = split(o),
    sr = split(r),
    sa = split(a);
  return {
    current: { orders: so.cur, refunds: sr.cur, ads: sa.cur },
    previous: { orders: so.prev, refunds: sr.prev, ads: sa.prev },
    settings: s,
  };
}

/** Line-level facts for product profit in `range` (by order date). */
export async function loadLineFacts(range: DateRange): Promise<LineFact[]> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const [lo, hi] = utcBounds(range);
  const rows = await db
    .select({
      lineId: orderLines.id,
      orderId: orders.id,
      createdAt: orders.createdAt,
      productId: orderLines.productId,
      productTitle: sql<string>`coalesce(${products.title}, ${orderLines.title})`,
      variantId: orderLines.variantId,
      variantTitle: orderLines.variantTitle,
      sku: orderLines.sku,
      quantity: orderLines.quantity,
      unitPrice: orderLines.unitPrice,
      discount: orderLines.discount,
      unitCost: unitCostSql(s.defaultCogsPercent, s.timezone),
      taxesIncluded: orders.taxesIncluded,
      orderTotal: orders.totalPrice,
      gateway: orders.gateway,
      shippingMethod: orders.shippingMethod,
      orderTaxes: orders.taxes,
      orderGross: orders.grossSales,
      orderDiscounts: orders.discounts,
      orderShipping: orders.shippingCharged,
      orderCreatedAt: orders.createdAt,
      weightGrams: orders.weightGrams,
      country: orders.shipCountry,
      channel: orders.salesChannel,
      carrier: orders.shippingCarrier,
      actualPaymentFee: orders.paymentFee,
      shippingOverride: orderCostOverrides.shippingCost,
    })
    .from(orderLines)
    .innerJoin(orders, joinOn(orders, orderLines, orders.id, orderLines.orderId))
    .leftJoin(orderCostOverrides, joinOn(orderCostOverrides, orders, orderCostOverrides.orderId, orders.id))
    .leftJoin(variants, joinOn(variants, orderLines, variants.id, orderLines.variantId))
    .leftJoin(products, joinOn(products, orderLines, products.id, orderLines.productId))
    .where(and(liveOrder(storeId), gte(orders.createdAt, lo), lt(orders.createdAt, hi)));

  const inRange = rows.filter((r) => {
    const day = toDayKey(r.createdAt, s.timezone);
    return day >= range.from && day <= range.to;
  });
  const orderIds = [...new Set(inRange.map((r) => r.orderId))];
  const refunded = new Map<string, number>();
  const restocked = new Map<string, number>();
  for (const ids of chunked(orderIds, 2000)) {
    const refundRows = await db.select({ lines: refunds.lines }).from(refunds).where(and(eq(refunds.storeId, storeId), inArray(refunds.orderId, ids)));
    for (const r of refundRows)
      for (const l of r.lines) {
        refunded.set(l.lineId, (refunded.get(l.lineId) ?? 0) + l.quantity);
        restocked.set(l.lineId, (restocked.get(l.lineId) ?? 0) + restockedQuantity(l));
      }
  }

  // Each order's shipping, fulfilment and payment fee, split over its lines by line revenue.
  const costs = costSettings(s);
  const byOrder = new Map<string, number[]>();
  inRange.forEach((r, i) => (byOrder.get(r.orderId) ?? byOrder.set(r.orderId, []).get(r.orderId)!).push(i));
  const orderCosts = new Array<number>(inRange.length).fill(0);
  for (const idx of byOrder.values()) {
    const first = inRange[idx[0]!]!;
    const fact = {
      day: toDayKey(first.orderCreatedAt, s.timezone),
      shippingMethod: first.shippingMethod,
      shippingCharged: first.orderShipping,
      totalPrice: first.orderTotal,
      gateway: first.gateway,
      grossSales: first.orderGross,
      discounts: first.orderDiscounts,
      taxes: first.orderTaxes,
      taxesIncluded: first.taxesIncluded,
      units: idx.reduce((n, i) => n + inRange[i]!.quantity, 0),
      weightGrams: first.weightGrams,
      country: first.country,
      channel: first.channel,
      carrier: first.carrier,
      actualPaymentFee: first.actualPaymentFee,
      shippingOverride: first.shippingOverride === null ? null : Number(first.shippingOverride),
    };
    const total = shippingCost(fact, costs) + paymentFee(fact, costs);
    const shares = allocateOrderCosts(
      idx.map((i) => inRange[i]!.unitPrice * inRange[i]!.quantity - inRange[i]!.discount),
      total,
    );
    idx.forEach((i, k) => (orderCosts[i] = shares[k]!));
  }

  return inRange.map((r, i) => ({
    orderId: r.orderId,
    orderCosts: orderCosts[i]!,
    productId: r.productId ?? `title:${r.productTitle}`,
    productTitle: r.productTitle,
    variantId: r.variantId ?? `${r.productId}:${r.variantTitle}`,
    variantTitle: r.variantTitle && r.variantTitle !== "Default Title" ? r.variantTitle : (r.sku ?? "Default"),
    quantity: r.quantity,
    netSales: (r.unitPrice * r.quantity - r.discount) * exTaxShare(r),
    cogs: Number(r.unitCost) * r.quantity,
    refundedQuantity: Math.min(r.quantity, refunded.get(r.lineId) ?? 0),
    restockedQuantity: Math.min(r.quantity, restocked.get(r.lineId) ?? 0),
  }));
}

/**
 * For tax-inclusive orders, the share of each price that is not tax, assuming the
 * tax is spread evenly over the order (exact per-line tax is not synced).
 */
function exTaxShare(r: { taxesIncluded: boolean; orderTaxes: number; orderGross: number; orderDiscounts: number; orderShipping: number }) {
  if (!r.taxesIncluded || r.orderTaxes <= 0) return 1;
  const total = r.orderGross - r.orderDiscounts + r.orderShipping;
  return total > 0 ? Math.max(0, 1 - r.orderTaxes / total) : 1;
}

function chunked<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Every customer order with its net revenue, for cohort LTV. */
export async function loadCustomerOrders(): Promise<CustomerOrder[]> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const refundTotals = db
    .select({ orderId: refunds.orderId, total: sql<string>`sum(${refunds.amount})`.as("total") })
    .from(refunds)
    .where(eq(refunds.storeId, storeId))
    .groupBy(refunds.orderId)
    .as("refund_totals");
  const rows = await db
    .select({
      customerId: orders.customerId,
      createdAt: orders.createdAt,
      gross: orders.grossSales,
      discounts: orders.discounts,
      shipping: orders.shippingCharged,
      includedTax: sql<string>`case when ${orders.taxesIncluded} then ${orders.taxes} else 0 end`,
      refunded: sql<string>`coalesce(${refundTotals.total}, 0)`,
      firstOrderAt: customers.firstOrderAt,
    })
    .from(orders)
    .leftJoin(refundTotals, eq(refundTotals.orderId, orders.id))
    .leftJoin(customers, joinOn(customers, orders, customers.id, orders.customerId))
    .where(and(liveOrder(storeId), isNotNull(orders.customerId)));
  return rows.map((r) => ({
    customerId: r.customerId!,
    day: toDayKey(r.createdAt, s.timezone),
    firstOrderDay: r.firstOrderAt ? toDayKey(r.firstOrderAt, s.timezone) : null,
    netRevenue: r.gross - r.discounts + r.shipping - Number(r.includedTax) - Number(r.refunded),
  }));
}

/** First day with synced orders and first day with ad data (store timezone), or null when there are none. */
export async function dataStart(): Promise<{ orders: string | null; ads: string | null }> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const [[o], [a]] = await Promise.all([
    db.select({ first: min(orders.createdAt) }).from(orders).where(eq(orders.storeId, storeId)),
    db.select({ first: min(adInsights.date) }).from(adInsights).where(eq(adInsights.storeId, storeId)),
  ]);
  return { orders: o?.first ? toDayKey(o.first, s.timezone) : null, ads: a?.first ?? null };
}

export async function listConnections() {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db.select().from(connections).where(eq(connections.storeId, storeId)).orderBy(asc(connections.provider));
}

/** Ad spend in a range that was converted from another currency: per source and currency, the rate days used. */
export interface SpendConversion {
  source: "meta" | "manual";
  currency: string;
  firstRateDate: string | null;
  lastRateDate: string | null;
  rows: number;
  typed: boolean;
}

export async function spendConversions(range: { from: string; to: string }): Promise<SpendConversion[]> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const q = async (source: "meta" | "manual", t: typeof adInsights | typeof manualAdSpend) => {
    const rows = await db
      .select({
        currency: t.currency,
        first: min(t.fxDate),
        last: sql<string | null>`max(${t.fxDate})`,
        n: sql<number>`count(*)::int`,
        typed: sql<boolean>`bool_or(${t.fxSource} <> 'ecb')`,
      })
      .from(t)
      .where(and(eq(t.storeId, storeId), gte(t.date, range.from), lt(t.date, sql`(${range.to}::date + 1)`), isNotNull(t.currency)))
      .groupBy(t.currency);
    return rows.map((r) => ({ source, currency: r.currency!, firstRateDate: r.first, lastRateDate: r.last, rows: Number(r.n), typed: Boolean(r.typed) }));
  };
  return [...(await q("meta", adInsights)), ...(await q("manual", manualAdSpend))];
}

/**
 * Orders recorded in another currency than the store's current one (the shop's currency was
 * changed in Shopify). Their amounts are Shopify's shop money of that time, not converted.
 */
export async function ordersInOtherCurrency(): Promise<{ currency: string; orders: number; last: Date | null }[]> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
  if (!s) return [];
  const rows = await db
    .select({ currency: orders.currency, n: sql<number>`count(*)::int`, last: sql<Date | null>`max(${orders.createdAt})` })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), sql`${orders.currency} <> ${s.currency}`))
    .groupBy(orders.currency);
  return rows.map((r) => ({ currency: r.currency, orders: Number(r.n), last: r.last ? new Date(r.last) : null }));
}

/** One line per conversion, for the UI and the API: "Meta spend converted from EUR at ECB rates of 2026-11-01 to 2026-12-02". */
export function describeConversion(c: SpendConversion): string {
  const what = c.source === "meta" ? "Meta spend" : "Other channels' spend";
  const days = c.firstRateDate === c.lastRateDate ? `of ${c.firstRateDate}` : `of ${c.firstRateDate} to ${c.lastRateDate}`;
  return `${what} converted from ${c.currency} at ${c.typed ? "ECB and typed-in" : "ECB"} rates ${days}.`;
}

/** What a reconnect form may show of the saved credentials: never a secret, only that one is saved. */
export interface SavedCredentials {
  shopify?: { shop: string; method: "client" | "token"; clientId?: string };
  meta?: { account: string };
}

export async function savedCredentials(): Promise<SavedCredentials> {
  const { decryptSecret } = await import("@/lib/secrets");
  const { parseShopifyCredentials } = await import("@/lib/sync");
  const out: SavedCredentials = {};
  for (const c of await listConnections()) {
    if (c.provider === "meta") out.meta = { account: c.account };
    if (c.provider === "shopify") {
      try {
        const cred = parseShopifyCredentials(decryptSecret(c.encryptedToken));
        out.shopify = "clientId" in cred ? { shop: c.account, method: "client", clientId: cred.clientId } : { shop: c.account, method: "token" };
      } catch {
        // Undecryptable (APP_SECRET changed): treat as not saved, so every field is asked for.
      }
    }
  }
  return out;
}

/** The current store's name, for receipts and the sidebar. */
export async function storeName(): Promise<string> {
  return (await currentStore()).name;
}

export async function listSyncRuns(limit = 50) {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db.select().from(syncRuns).where(eq(syncRuns.storeId, storeId)).orderBy(desc(syncRuns.startedAt)).limit(limit);
}

/** Distinct gateways, shipping methods, carriers, countries and sales channels seen in orders, for the forms. */
export async function listCostKeys() {
  const storeId = await currentStoreId();
  const db = await getDb();
  const distinct = (col: AnyColumn) => db.selectDistinct({ v: sql<string | null>`${col}` }).from(orders).where(and(eq(orders.storeId, storeId), isNotNull(col)));
  const [gateways, methods, carriers, countries, channels] = await Promise.all([
    distinct(orders.gateway),
    distinct(orders.shippingMethod),
    distinct(orders.shippingCarrier),
    distinct(orders.shipCountry),
    distinct(orders.salesChannel),
  ]);
  const list = (rows: { v: string | null }[]) => rows.map((g) => g.v!).sort();
  return { gateways: list(gateways), shippingMethods: list(methods), carriers: list(carriers), countries: list(countries), channels: list(channels) };
}

/** Report pages send new installs to onboarding until the first data arrives. */
export async function requireStoreData() {
  const { redirect } = await import("next/navigation");
  if (!isDemo() && !(await hasStoreData())) redirect("/setup");
}

export async function hasStoreData(): Promise<boolean> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const [row] = await db.select({ id: orders.id }).from(orders).where(eq(orders.storeId, storeId)).limit(1);
  const [ad] = await db.select({ id: adInsights.adId }).from(adInsights).where(eq(adInsights.storeId, storeId)).limit(1);
  return Boolean(row || ad);
}

/** Ad spend and first-time customers per calendar month, for CAC by cohort. */
export async function loadMonthlyAcquisition(): Promise<Map<string, { spend: number; newCustomers: number }>> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const [spend, manual, firsts] = await Promise.all([
    db
      .select({ month: sql<string>`to_char(${adInsights.date}, 'YYYY-MM')`, spend: sql<string>`sum(${adInsights.spend})` })
      .from(adInsights)
      .where(eq(adInsights.storeId, storeId))
      .groupBy(sql`1`),
    db
      .select({ month: sql<string>`to_char(${manualAdSpend.date}, 'YYYY-MM')`, spend: sql<string>`sum(${manualAdSpend.spend})` })
      .from(manualAdSpend)
      .where(eq(manualAdSpend.storeId, storeId))
      .groupBy(sql`1`),
    db.select({ first: customers.firstOrderAt }).from(customers).where(and(eq(customers.storeId, storeId), isNotNull(customers.firstOrderAt))),
  ]);
  const out = new Map<string, { spend: number; newCustomers: number }>();
  const get = (m: string) => out.get(m) ?? out.set(m, { spend: 0, newCustomers: 0 }).get(m)!;
  for (const r of [...spend, ...manual]) get(r.month).spend += Number(r.spend);
  for (const r of firsts) get(toDayKey(r.first!, s.timezone).slice(0, 7)).newCustomers += 1;
  return out;
}

/* ---------------------------------------------------------------- v1.1 loaders */

/** Orders placed in `range`, newest first, with the figures for the orders table. */
export async function listOrders(range: DateRange, limit = 200) {
  return (await listOrderRows(range, { limit })).rows;
}

/**
 * One page of the Orders list, newest first, and how many orders match. `lossesOnly`: orders that lost
 * money before ads (contribution below zero), which needs every order's refunds, so it is computed in full.
 */
export async function listOrderRows(range: DateRange, opts: { limit?: number; offset?: number; lossesOnly?: boolean } = {}) {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const all = (await loadOrders(db, storeId, range, s)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const limit = opts.limit ?? 200;
  const offset = Math.max(0, opts.offset ?? 0);
  if (opts.lossesOnly) {
    const losses = (await withOrderCosts(db, storeId, s, all)).filter((o) => o.contribution < 0);
    return { rows: losses.slice(offset, offset + limit), total: losses.length };
  }
  return { rows: await withOrderCosts(db, storeId, s, all.slice(offset, offset + limit)), total: all.length };
}

async function withOrderCosts(db: Db, storeId: number, s: StoreSettings, rows: Awaited<ReturnType<typeof loadOrders>>) {
  const costs = costSettings(s);
  const refunded = await refundsByOrder(db, storeId, s, rows.map((o) => o.id));
  // Same definitions as the Overview and the order receipt: net revenue is after refunds (ex-tax), and
  // a refund's restocked items come off COGS. Here every refund of the order counts, whenever it happened.
  return rows.map((o) => {
    const grossRevenue = o.grossSales - o.discounts + o.shippingCharged - (o.taxesIncluded ? o.taxes : 0);
    const r = refunded.get(o.id) ?? { amount: 0, cogsReversed: 0 };
    const netRevenue = grossRevenue - r.amount;
    const cogs = o.cogs - r.cogsReversed;
    const ship = shippingCost(o, costs);
    const fee = paymentFee(o, costs);
    return { ...o, grossRevenue, refunds: r.amount, netRevenue, sales: netRevenue, cogs, shipping: ship, fee, contribution: netRevenue - cogs - ship - fee };
  });
}

/** Everything the per-order receipt needs: the order, its lines with resolved costs, its refunds, and its day's ad spend. */
export async function loadOrderReceiptData(orderId: string) {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const [order] = await db.select().from(orders).where(and(eq(orders.storeId, storeId), eq(orders.id, orderId)));
  if (!order) return null;
  const [override] = await db
    .select({ shippingCost: orderCostOverrides.shippingCost })
    .from(orderCostOverrides)
    .where(and(eq(orderCostOverrides.storeId, storeId), eq(orderCostOverrides.orderId, orderId)));
  const day = toDayKey(order.createdAt, s.timezone);
  const [lines, refundRows] = await Promise.all([
    db
      .select({ line: orderLines, shopifyCost: variants.unitCost })
      .from(orderLines)
      .leftJoin(variants, joinOn(variants, orderLines, variants.id, orderLines.variantId))
      .where(and(eq(orderLines.storeId, storeId), eq(orderLines.orderId, orderId))),
    db.select().from(refunds).where(and(eq(refunds.storeId, storeId), eq(refunds.orderId, orderId))).orderBy(asc(refunds.createdAt)),
  ]);
  const variantIds = [...new Set(lines.map((l) => l.line.variantId).filter((v): v is string => Boolean(v)))];
  const ledger = variantIds.length ? await db.select().from(cogsLedger).where(and(eq(cogsLedger.storeId, storeId), inArray(cogsLedger.variantId, variantIds))) : [];
  const refundedQty = new Map<string, number>();
  const restockedQty = new Map<string, number>();
  for (const r of refundRows)
    for (const l of r.lines) {
      refundedQty.set(l.lineId, (refundedQty.get(l.lineId) ?? 0) + l.quantity);
      restockedQty.set(l.lineId, (restockedQty.get(l.lineId) ?? 0) + restockedQuantity(l));
    }
  const items = lines.map(({ line, shopifyCost }) => ({
    id: line.id,
    title: line.title,
    variantTitle: line.variantTitle,
    sku: line.sku,
    variantId: line.variantId,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discount: line.discount,
    refundedQuantity: Math.min(line.quantity, refundedQty.get(line.id) ?? 0),
    restockedQuantity: Math.min(line.quantity, restockedQty.get(line.id) ?? 0),
    cost: costOnDate(
      ledger.filter((e) => e.variantId === line.variantId),
      day,
      { snapshot: line.unitCost, shopify: shopifyCost, unitPrice: line.unitPrice, defaultCogsPercent: s.defaultCogsPercent },
    ),
  }));
  const dayFacts = await loadPeriodFacts({ from: day, to: day });
  const dayAds = dayFacts.current.ads.reduce((n, a) => n + a.spend, 0);
  return {
    order: {
      ...order,
      day,
      weightGrams: order.weightGrams,
      country: order.shipCountry,
      channel: order.salesChannel,
      carrier: order.shippingCarrier,
      actualPaymentFee: order.paymentFee,
      shippingOverride: override ? Number(override.shippingCost) : null,
    },
    items,
    refunds: refundRows.map((r) => ({ day: toDayKey(r.createdAt, s.timezone), amount: r.amount, tax: r.tax })),
    day: { adSpend: dayAds, orders: dayFacts.current.orders.length },
    settings: s,
  };
}

/** Variants (with recent units) that have no unit cost anywhere and fall back to the default COGS %. */
export async function variantsWithoutCost(days = 30) {
  const storeId = await currentStoreId();
  const db = await getDb();
  // A raw sql`` parameter goes to the driver as is: postgres-js refuses a Date there (PGlite accepts it).
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      variantTitle: variants.title,
      productTitle: products.title,
      units: sql<string>`coalesce((select sum(${orderLines.quantity}) from ${orderLines} inner join ${orders} on ${orders.storeId} = ${orderLines.storeId} and ${orders.id} = ${orderLines.orderId}
        where ${orderLines.storeId} = ${variants.storeId} and ${orderLines.variantId} = ${variants.id} and ${orderLines.unitCost} is null and ${orders.createdAt} >= ${since.toISOString()}::timestamptz), 0)`,
    })
    .from(variants)
    .leftJoin(products, joinOn(products, variants, products.id, variants.productId))
    .where(
      and(
        eq(variants.storeId, storeId),
        isNull(variants.unitCost),
        sql`not exists (select 1 from ${cogsLedger} where ${cogsLedger.storeId} = ${variants.storeId} and ${cogsLedger.variantId} = ${variants.id})`,
      ),
    );
  return rows
    .map((r) => ({ ...r, units: Number(r.units), name: `${r.productTitle ?? "Unknown product"}${r.variantTitle && r.variantTitle !== "Default Title" ? ` (${r.variantTitle})` : ""}` }))
    .sort((a, b) => b.units - a.units);
}

/** Each connection with its latest run, and failed runs in the last 7 days. */
export async function syncHealth() {
  const storeId = await currentStoreId();
  const db = await getDb();
  const [conns, runs] = await Promise.all([
    db.select().from(connections).where(eq(connections.storeId, storeId)),
    db
      .select()
      .from(syncRuns)
      .where(and(eq(syncRuns.storeId, storeId), gte(syncRuns.startedAt, new Date(Date.now() - 7 * 86_400_000))))
      .orderBy(desc(syncRuns.startedAt)),
  ]);
  const providers = [...new Set([...conns.map((c) => c.provider as string), ...runs.map((r) => r.provider)])];
  return providers.map((provider) => {
    const conn = conns.find((c) => c.provider === provider);
    const mine = runs.filter((r) => r.provider === provider);
    const last = mine[0];
    const lastSuccess = mine.find((r) => r.status === "success");
    return {
      provider,
      connected: Boolean(conn),
      lastSyncedAt: conn?.lastSyncedAt ?? lastSuccess?.finishedAt ?? null,
      lastStatus: (last?.status ?? null) as "success" | "error" | "running" | null,
      lastError: last?.status === "error" ? last.message : null,
      failures7d: mine.filter((r) => r.status === "error").length,
      warning: conn?.warning ?? null,
    };
  });
}

export async function listManualSpend(limit = 400) {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db.select().from(manualAdSpend).where(eq(manualAdSpend.storeId, storeId)).orderBy(desc(manualAdSpend.date), asc(manualAdSpend.channel)).limit(limit);
}

/** Every variant with its Shopify cost and its ledger entries (newest first). */
export async function listCostLedger() {
  const storeId = await currentStoreId();
  const db = await getDb();
  const [rows, entries] = await Promise.all([
    db
      .select({ id: variants.id, sku: variants.sku, title: variants.title, price: variants.price, shopifyCost: variants.unitCost, productTitle: products.title })
      .from(variants)
      .leftJoin(products, joinOn(products, variants, products.id, variants.productId))
      .where(eq(variants.storeId, storeId))
      .orderBy(asc(products.title), asc(variants.title)),
    db.select().from(cogsLedger).where(eq(cogsLedger.storeId, storeId)).orderBy(desc(cogsLedger.effectiveFrom)),
  ]);
  return rows.map((v) => ({ ...v, productTitle: v.productTitle ?? "Unknown product", entries: entries.filter((e) => e.variantId === v.id) }));
}

export async function listChannels() {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db
    .select({
      id: notificationChannels.id,
      kind: notificationChannels.kind,
      display: notificationChannels.display,
      enabled: notificationChannels.enabled,
      lastSentAt: notificationChannels.lastSentAt,
      lastError: notificationChannels.lastError,
    })
    .from(notificationChannels)
    .where(eq(notificationChannels.storeId, storeId))
    .orderBy(asc(notificationChannels.id));
}

/** All five alert rules, with stored values where saved. */
export async function listAlertRules() {
  const storeId = await currentStoreId();
  const db = await getDb();
  const rows = await db.select({ kind: alertRules.kind, enabled: alertRules.enabled, threshold: alertRules.threshold }).from(alertRules).where(eq(alertRules.storeId, storeId));
  return ALERT_KINDS.map((kind) => rows.find((r) => r.kind === kind) ?? { kind, enabled: false, threshold: null });
}

export async function recentNotifications(limit = 20) {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db.select().from(notificationLog).where(eq(notificationLog.storeId, storeId)).orderBy(desc(notificationLog.createdAt)).limit(limit);
}

/** Tokens that can read the current store: scoped to it, or to every store. */
export async function listApiTokens() {
  const storeId = await currentStoreId();
  const db = await getDb();
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      storeId: apiTokens.storeId,
      createdBy: apiTokens.createdBy,
      createdAt: apiTokens.createdAt,
      lastUsedAt: apiTokens.lastUsedAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .where(or(eq(apiTokens.storeId, storeId), isNull(apiTokens.storeId)))
    .orderBy(desc(apiTokens.createdAt));
}

/** Orders, refunds and ad rows for `range` only. */
export async function loadFacts(range: DateRange): Promise<Facts & { settings: StoreSettings }> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await settingsFor(storeId);
  const [o, r, a] = await Promise.all([loadOrders(db, storeId, range, s), loadRefunds(db, storeId, range, s), loadAds(db, storeId, range)]);
  return { orders: o, refunds: r, ads: a, settings: s };
}
