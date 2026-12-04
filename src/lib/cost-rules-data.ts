import "server-only";
import { and, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { orderCostOverrides, orders, refunds } from "@/db/schema";
import { currentStoreId } from "@/lib/stores";
import { costSettings, getSettings, loadFacts, settingsFor, storeToday } from "@/lib/data";
import {
  addDays,
  dayBases,
  expensesForRange,
  orderCosts,
  pickRule,
  summarize,
  toDayKey,
  type CostRule,
  type DateRange,
  type RuleDraft,
  type RuleKind,
} from "@/lib/metrics";

/*
 * Loaders for the Cost rules page, the preview, Data health and the monthly P&L.
 * Every one starts with currentStoreId(), which requires a viewer and a store they may see.
 */

/** The last 30 days ending today (store timezone). */
export async function last30(): Promise<DateRange> {
  const today = await storeToday();
  return { from: addDays(today, -29), to: today };
}

export interface RulePreview {
  range: DateRange;
  currency: string;
  /** Orders in the range, and how many this rule would decide. */
  orders: number;
  matched: number;
  /** Net profit over the range now and with the rule saved, and the difference. */
  before: number;
  after: number;
  change: number;
  /** The most recent orders the rule matches: what they cost now and with the rule. */
  samples: { id: string; name: string; day: string; detail: string; before: number; after: number }[];
  /** Recent orders it does not match, with the reason a shopper of rules usually wants (country, weight, method). */
  missed: { id: string; name: string; why: string }[];
}

const PREVIEW_ID = 2_000_000_000;

function whyNot(r: RuleDraft, o: { country?: string | null; weightGrams?: number | null; shippingMethod: string | null; carrier?: string | null; channel?: string | null; gateway: string | null; day: string }): string {
  const bits: string[] = [];
  if ((r.effectiveFrom && o.day < r.effectiveFrom) || (r.effectiveTo && o.day > r.effectiveTo)) bits.push(`dated ${o.day}`);
  if (r.countries.length && !(o.country && r.countries.includes(o.country))) bits.push(`ships to ${o.country ?? "an unknown country"}`);
  if (r.minGrams !== null || r.maxGrams !== null) {
    if (o.weightGrams === null || o.weightGrams === undefined) bits.push("no weight");
    else if ((r.minGrams !== null && o.weightGrams < r.minGrams) || (r.maxGrams !== null && o.weightGrams >= r.maxGrams)) bits.push(`${(o.weightGrams / 1000).toFixed(2)} kg`);
  }
  if (r.methods.length) bits.push(`method ${o.carrier ?? o.shippingMethod ?? "none"}`);
  if (r.channels.length) bits.push(`channel ${o.channel ?? "unknown"}`);
  if (r.gateways.length) bits.push(`gateway ${o.gateway ?? "none"}`);
  return bits.join(", ") || "a rule with a lower priority number wins";
}

/**
 * What a rule would change before it is saved: it is added (or replaces the rule `replaceId`) and the
 * last 30 days are worked out again. Reads only; works for read-only viewers and the demo.
 */
export async function previewRule(draft: RuleDraft, replaceId: number | null): Promise<RulePreview> {
  const range = await last30();
  const facts = await loadFacts(range);
  const base = costSettings(facts.settings);
  const id = replaceId ?? PREVIEW_ID;
  const rule: CostRule = { ...draft, id };
  const next = { ...base, rules: [...(base.rules ?? []).filter((r) => r.id !== replaceId), rule] };
  const before = summarize(facts.orders, facts.refunds, facts.ads, base, range);
  const after = summarize(facts.orders, facts.refunds, facts.ads, next, range);
  const kind: RuleKind = draft.kind;
  const newest = [...facts.orders].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const matching = newest.filter((o) => pickRule(next.rules, kind, o)?.id === id);
  const sum = (c: ReturnType<typeof orderCosts>) => c.lines.filter((l) => l.kind === kind || (kind === "packaging" && l.kind === "packaging")).reduce((n, l) => n + l.amount, 0);
  return {
    range,
    currency: facts.settings.currency,
    orders: facts.orders.length,
    matched: matching.length,
    before: before.netProfit,
    after: after.netProfit,
    change: after.netProfit - before.netProfit,
    samples: matching.slice(0, 8).map((o) => {
      const now = orderCosts(o, base);
      const then = orderCosts(o, next);
      return {
        id: o.id,
        name: o.name,
        day: o.day,
        detail: then.lines.find((l) => l.ruleId === id)?.detail ?? "",
        before: sum(now),
        after: sum(then),
      };
    }),
    missed: newest
      .filter((o) => !matching.includes(o))
      .slice(0, 5)
      .map((o) => ({ id: o.id, name: o.name, why: ruleMatchesIgnoringPriority(rule, o) ? "another rule wins (lower priority number or more specific)" : whyNot(draft, o) })),
  };
}

function ruleMatchesIgnoringPriority(rule: CostRule, o: Parameters<typeof pickRule>[2]) {
  return pickRule([rule], rule.kind, o) !== null;
}

export interface UnmatchedReport {
  range: DateRange;
  orders: number;
  /** Per kind: orders where rules of that kind existed on the order day but none matched. */
  byKind: { kind: RuleKind; count: number; samples: { id: string; name: string; day: string; country: string | null; weightGrams: number | null; method: string | null }[] }[];
  /** Orders without the details rules match on (synced before v0.5, or not readable). */
  missingWeight: number;
  missingCountry: number;
  missingChannel: number;
  /** Rules that use weight, country or channel exist. */
  usesWeight: boolean;
  usesCountry: boolean;
  usesChannel: boolean;
  overrides: number;
}

/** Orders that no rule matched in `range`, for Data health and the Cost rules page. */
export async function unmatchedCostOrders(range: DateRange): Promise<UnmatchedReport> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const facts = await loadFacts(range);
  const s = costSettings(facts.settings);
  const rules = s.rules ?? [];
  const byKind = new Map<RuleKind, UnmatchedReport["byKind"][number]>();
  for (const o of [...facts.orders].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    for (const kind of orderCosts(o, s).unmatched) {
      const entry = byKind.get(kind) ?? byKind.set(kind, { kind, count: 0, samples: [] }).get(kind)!;
      entry.count++;
      if (entry.samples.length < 5)
        entry.samples.push({ id: o.id, name: o.name, day: o.day, country: o.country ?? null, weightGrams: o.weightGrams ?? null, method: o.carrier ?? o.shippingMethod ?? null });
    }
  }
  const [ov] = await db.select({ n: count() }).from(orderCostOverrides).where(eq(orderCostOverrides.storeId, storeId));
  return {
    range,
    orders: facts.orders.length,
    byKind: [...byKind.values()],
    missingWeight: facts.orders.filter((o) => o.weightGrams === null || o.weightGrams === undefined).length,
    missingCountry: facts.orders.filter((o) => !o.country).length,
    missingChannel: facts.orders.filter((o) => !o.channel).length,
    usesWeight: rules.some((r) => r.minGrams !== null || r.maxGrams !== null || r.perKgCents > 0),
    usesCountry: rules.some((r) => r.countries.length > 0),
    usesChannel: rules.some((r) => r.channels.length > 0),
    overrides: Number(ov?.n ?? 0),
  };
}

/* ------------------------------------------------------------------ monthly P&L */

export interface PnlLine {
  section: "Revenue" | "Cost of goods" | "Fulfilment" | "Fees" | "Marketing" | "Operating expenses" | "Result" | "Memo";
  line: string;
  /** Signed: revenue positive, costs negative; results and memo lines as they are. */
  amount: number;
  /** For journals: which default account the line books to (see ACCOUNTS). */
  account: AccountKey | null;
}

export type AccountKey = "sales" | "shipping_income" | "discounts" | "refunds" | "cogs" | "freight" | "merchant_fees" | "marketplace_fees" | "advertising" | "expenses" | "clearing";

export interface MonthlyPnl {
  month: string;
  range: DateRange;
  /** The month is not over yet (the range ends today). */
  partial: boolean;
  currency: string;
  storeName?: string;
  lines: PnlLine[];
  netProfit: number;
  /** Tax collected on orders placed in the month and refunded in it, per ship-to country. */
  taxByCountry: { country: string; collected: number; refunded: number }[];
}

const CHANNEL_LABEL: Record<string, string> = { meta: "Meta", google: "Google", tiktok: "TikTok", bing: "Microsoft (Bing)", pinterest: "Pinterest", other: "Other channels" };

/** "2026-11" → its first and last day (the last day capped at today). */
export function monthRange(month: string, today: string): DateRange & { partial: boolean } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("month must be YYYY-MM");
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const last = `${month}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, "0")}`;
  if (from > today) throw new Error("That month has not started yet.");
  return { from, to: last > today ? today : last, partial: last > today };
}

/** Every line of one month's P&L, in the store currency, from the same formulas as the Overview. */
export async function monthlyPnl(month: string): Promise<MonthlyPnl> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const today = await storeToday();
  const range = monthRange(month, today);
  const facts = await loadFacts(range);
  const settings = await settingsFor(storeId);
  const costs = costSettings(settings);
  const sum = summarize(facts.orders, facts.refunds, facts.ads, costs, range);

  // Cost lines by kind, from the rule engine (the same split the receipts show).
  const byKey = new Map<string, number>();
  for (const o of facts.orders) for (const l of orderCosts(o, costs).lines) byKey.set(l.key, (byKey.get(l.key) ?? 0) + l.amount);
  const ads = new Map<string, number>();
  for (const a of facts.ads) ads.set(a.channel ?? "meta", (ads.get(a.channel ?? "meta") ?? 0) + a.spend);
  const exp = expensesForRange(costs.expenses ?? [], range.from, range.to, dayBases(facts.orders, facts.refunds, facts.ads));
  const settingsFixed = sum.fixedCosts - sum.expenses;

  const lines: PnlLine[] = [
    { section: "Revenue", line: "Gross sales", amount: sum.grossSales, account: "sales" },
    { section: "Revenue", line: "Shipping charged", amount: sum.shippingRevenue, account: "shipping_income" },
    ...(sum.includedTax ? [{ section: "Revenue" as const, line: "Tax inside prices (not revenue)", amount: -sum.includedTax, account: "sales" as const }] : []),
    { section: "Revenue", line: "Discounts", amount: -sum.discounts, account: "discounts" },
    { section: "Revenue", line: "Refunds (ex tax)", amount: -sum.refunds, account: "refunds" },
    { section: "Result", line: "Net revenue", amount: sum.netRevenue, account: null },
    { section: "Cost of goods", line: "Cost of goods sold (after restocked refunds)", amount: -sum.cogs, account: "cogs" },
    { section: "Result", line: "Gross profit", amount: sum.grossProfit, account: null },
    { section: "Fulfilment", line: "Shipping (carrier)", amount: -(byKey.get("shipping:carrier") ?? 0), account: "freight" },
    { section: "Fulfilment", line: "Packaging and fulfilment", amount: -(byKey.get("shipping:packaging") ?? 0), account: "freight" },
    ...(byKey.get("shipping:pick") ? [{ section: "Fulfilment" as const, line: "Pick fees", amount: -(byKey.get("shipping:pick") ?? 0), account: "freight" as const }] : []),
    { section: "Fees", line: "Payment fees", amount: -(byKey.get("fees:gateway") ?? 0), account: "merchant_fees" },
    ...(byKey.get("fees:channel") ? [{ section: "Fees" as const, line: "Sales channel fees", amount: -(byKey.get("fees:channel") ?? 0), account: "marketplace_fees" as const }] : []),
    ...[...ads].sort((a, b) => b[1] - a[1]).map(([ch, spend]) => ({ section: "Marketing" as const, line: `Ad spend: ${CHANNEL_LABEL[ch] ?? ch}`, amount: -spend, account: "advertising" as const })),
    { section: "Result", line: "Contribution margin", amount: sum.contributionMargin, account: null },
    ...(Math.abs(settingsFixed) >= 0.005 ? [{ section: "Operating expenses" as const, line: "Monthly fixed costs (settings)", amount: -settingsFixed, account: "expenses" as const }] : []),
    ...exp.items.map((e) => ({ section: "Operating expenses" as const, line: e.name, amount: -e.amount, account: "expenses" as const })),
    { section: "Result", line: "Net profit", amount: sum.netProfit, account: null },
    { section: "Memo", line: "Tax collected (not in revenue)", amount: sum.taxes, account: null },
    { section: "Memo", line: "Tax refunded", amount: sum.refundedTax, account: null },
    { section: "Memo", line: "Orders", amount: sum.orders, account: null },
  ];

  // Tax per ship-to country: orders placed in the month, and refunds issued in it.
  const tz = settings.timezone;
  const taxByCountry = new Map<string, { collected: number; refunded: number }>();
  const get = (c: string | null | undefined) => {
    const k = c || "Unknown";
    return taxByCountry.get(k) ?? taxByCountry.set(k, { collected: 0, refunded: 0 }).get(k)!;
  };
  for (const o of facts.orders) get(o.country).collected += o.taxes;
  const lo = new Date(`${addDays(range.from, -1)}T00:00:00Z`);
  const hi = new Date(`${addDays(range.to, 2)}T00:00:00Z`);
  const refundRows = await db
    .select({ createdAt: refunds.createdAt, tax: refunds.tax, country: orders.shipCountry })
    .from(refunds)
    .innerJoin(orders, and(eq(orders.storeId, refunds.storeId), eq(orders.id, refunds.orderId)))
    .where(and(eq(refunds.storeId, storeId), gte(refunds.createdAt, lo), lt(refunds.createdAt, hi)));
  for (const r of refundRows) {
    const d = toDayKey(r.createdAt, tz);
    if (d >= range.from && d <= range.to && r.tax) get(r.country).refunded += r.tax;
  }

  return {
    month,
    range: { from: range.from, to: range.to },
    partial: range.partial,
    currency: settings.currency,
    lines: lines.map((l) => ({ ...l, amount: l.section === "Memo" && l.line === "Orders" ? l.amount : Math.round(l.amount * 100) / 100 })),
    netProfit: Math.round(sum.netProfit * 100) / 100,
    taxByCountry: [...taxByCountry]
      .map(([country, v]) => ({ country, collected: Math.round(v.collected * 100) / 100, refunded: Math.round(v.refunded * 100) / 100 }))
      .sort((a, b) => b.collected - a.collected),
  };
}

/** Orders by name or id, for the per-order shipping cost import. */
export async function resolveOrderRefs(refs: readonly string[]): Promise<Map<string, string>> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const out = new Map<string, string>();
  const names = refs.filter((r) => r.startsWith("#"));
  const ids = refs.filter((r) => r.startsWith("gid://"));
  for (let i = 0; i < names.length; i += 2000) {
    const part = names.slice(i, i + 2000);
    for (const o of await db.select({ id: orders.id, name: orders.name }).from(orders).where(and(eq(orders.storeId, storeId), inArray(orders.name, part)))) out.set(o.name, o.id);
  }
  for (let i = 0; i < ids.length; i += 2000) {
    const part = ids.slice(i, i + 2000);
    for (const o of await db.select({ id: orders.id }).from(orders).where(and(eq(orders.storeId, storeId), inArray(orders.id, part)))) out.set(o.id, o.id);
  }
  // Anything else (a bare long number): a Shopify order id.
  const rest = refs.filter((r) => !r.startsWith("#") && !r.startsWith("gid://"));
  if (rest.length) {
    const gids = rest.map((r) => `gid://shopify/Order/${r.replace(/\D/g, "")}`);
    for (const o of await db.select({ id: orders.id }).from(orders).where(and(eq(orders.storeId, storeId), inArray(orders.id, gids)))) {
      const ref = rest[gids.indexOf(o.id)];
      if (ref) out.set(ref, o.id);
    }
  }
  return out;
}

/** Overview of the current store's rules page: counts the page shows next to the tables. */
export async function costRulesOverview() {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = await getSettings();
  const [ov] = await db
    .select({ n: count(), total: sql<string>`coalesce(sum(${orderCostOverrides.shippingCost}), 0)` })
    .from(orderCostOverrides)
    .where(eq(orderCostOverrides.storeId, storeId));
  return { settings: s, rules: s.costRules, expenses: s.expenses, overrides: { count: Number(ov?.n ?? 0), total: Number(ov?.total ?? 0) } };
}
