import { PGlite } from "@electric-sql/pglite";
import { and, count, eq, sum } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { journalLines, plainRows, quickbooksRows, QBO_COLUMNS, xeroRows, XERO_COLUMNS } from "@/lib/accounting";
import { upsertRateRules, upsertShippingOverrides } from "@/lib/cost-imports";
import { readExpenseForm, readRuleForm } from "@/lib/cost-rule-form";
import type { MonthlyPnl } from "@/lib/cost-rules-data";
import {
  compareRules,
  expenseOnDay,
  expensesForRange,
  normaliseOrderRef,
  orderCosts,
  orderReceipt,
  parseCountries,
  pctOfCents,
  pickRule,
  rateCsvRow,
  RATE_CSV_HEADER,
  readRateRecords,
  readShippingCostRecords,
  summarize,
  toCents,
  type CostRule,
  type CostSettings,
  type Expense,
  type OrderFact,
} from "@/lib/metrics";
import { parseCsv, toCsv } from "@/lib/csv";
import { carrierOf, parseOrdersPage, salesChannelOf, weightOf } from "@/lib/shopify/parse";
import { isAddressAccessError } from "@/lib/shopify/client";
import { ORDERS_QUERY, ORDERS_QUERY_NO_ADDRESS } from "@/lib/shopify/queries";
import ordersPage1 from "./fixtures/shopify-orders-page1.json";

const BASE: CostSettings = {
  paymentFeePercent: 2.9,
  paymentFeeFixed: 0.3,
  gatewayFees: {},
  fulfilmentCostPerOrder: 2,
  shippingRates: { Standard: 5 },
  shippingCostFromCharged: true,
  monthlyFixedCosts: 0,
};

let nextId = 1;
function rule(p: Partial<CostRule> & Pick<CostRule, "kind">): CostRule {
  return {
    id: nextId++,
    name: `${p.kind} rule`,
    priority: 100,
    effectiveFrom: null,
    effectiveTo: null,
    countries: [],
    methods: [],
    channels: [],
    gateways: [],
    minGrams: null,
    maxGrams: null,
    fixedCents: 0,
    perKgCents: 0,
    perItemCents: 0,
    percent: 0,
    ...p,
  };
}

function order(p: Partial<OrderFact> = {}): OrderFact {
  return {
    id: "o1",
    day: "2026-11-20",
    customerId: null,
    isNewCustomer: false,
    grossSales: 100,
    discounts: 0,
    shippingCharged: 6,
    taxes: 0,
    gateway: "shopify_payments",
    shippingMethod: "DHL Express Worldwide",
    totalPrice: 106,
    cogs: 30,
    units: 3,
    weightGrams: 2400,
    country: "DE",
    channel: "Online Store",
    carrier: "dhl-express",
    ...p,
  };
}

const EU = parseCountries("EU");

describe("cost rule matching and precedence", () => {
  const worldwide = rule({ kind: "shipping", name: "DHL worldwide", methods: ["DHL"], fixedCents: 2500 });
  const eu02 = rule({ kind: "shipping", name: "DHL EU 0–2 kg", countries: EU, methods: ["DHL"], minGrams: 0, maxGrams: 2000, fixedCents: 990 });
  const eu25 = rule({ kind: "shipping", name: "DHL EU 2–5 kg", countries: EU, methods: ["DHL"], minGrams: 2000, maxGrams: 5000, fixedCents: 520, perKgCents: 110 });
  const s: CostSettings = { ...BASE, rules: [worldwide, eu02, eu25] };

  it("a 2.4 kg order to DE via DHL matches the EU 2–5 kg rule, not the worldwide one", () => {
    expect(pickRule(s.rules!, "shipping", order())?.id).toBe(eu25.id);
    const c = orderCosts(order(), s);
    const ship = c.lines.find((l) => l.key === "shipping:carrier")!;
    // 5.20 + 1.10/kg × 2.4 kg = 5.20 + 2.64
    expect(toCents(ship.amount)).toBe(784);
    expect(ship.ruleId).toBe(eu25.id);
    expect(ship.detail).toBe(`DHL EU 2–5 kg, DE, 2.40 kg, dhl-express: 5.20 + 1.10/kg × 2.40 kg → 7.84 (rule #${eu25.id})`);
  });

  it("weight bands: min inclusive, max exclusive; an order without a weight only matches rules without a band", () => {
    expect(pickRule(s.rules!, "shipping", order({ weightGrams: 2000 }))?.id).toBe(eu25.id);
    expect(pickRule(s.rules!, "shipping", order({ weightGrams: 1999 }))?.id).toBe(eu02.id);
    expect(pickRule(s.rules!, "shipping", order({ weightGrams: null }))?.id).toBe(worldwide.id);
  });

  it("an order outside every band falls back to the settings and is flagged, never costed at zero", () => {
    const narrow: CostSettings = { ...BASE, rules: [eu02, eu25] };
    const heavy = order({ weightGrams: 7000, shippingMethod: "Standard" });
    const c = orderCosts(heavy, narrow);
    expect(c.unmatched).toEqual(["shipping"]);
    const ship = c.lines.find((l) => l.key === "shipping:carrier")!;
    expect(ship.source).toBe("settings");
    expect(ship.amount).toBe(5);
    expect(ship.detail).toContain("no shipping rule matched");
    // Without a rate for the method, the charged shipping is used (not zero).
    const c2 = orderCosts(order({ weightGrams: 7000, shippingMethod: "Bulky" }), narrow);
    expect(c2.lines.find((l) => l.key === "shipping:carrier")!.amount).toBe(6);
  });

  it("precedence: priority, then specificity, then later effective-from, then lower id", () => {
    const a = rule({ kind: "gateway", gateways: ["paypal"], priority: 50 });
    const b = rule({ kind: "gateway", gateways: ["paypal"], priority: 100 });
    expect([b, a].sort(compareRules)[0]).toBe(a);
    const specific = rule({ kind: "shipping", countries: ["DE"], methods: ["DHL"] });
    const general = rule({ kind: "shipping", methods: ["DHL"] });
    expect(pickRule([general, specific], "shipping", order())).toBe(specific);
    const old = rule({ kind: "shipping", effectiveFrom: "2026-01-01" });
    const newer = rule({ kind: "shipping", effectiveFrom: "2026-11-01" });
    expect(pickRule([old, newer], "shipping", order())).toBe(newer);
    const first = rule({ kind: "pick", perItemCents: 10 });
    const second = rule({ kind: "pick", perItemCents: 20 });
    expect(pickRule([second, first], "pick", order())).toBe(first);
    // Same rules in any order give the same answer.
    const all = [old, newer, general, specific];
    expect(pickRule([...all].reverse(), "shipping", order())).toBe(pickRule(all, "shipping", order()));
  });

  it("matching on channel, gateway (exact) and method (contains, any case)", () => {
    const tiktok = rule({ kind: "channel", channels: ["tiktok"], percent: 6, fixedCents: 30 });
    expect(pickRule([tiktok], "channel", order({ channel: "TikTok" }))).toBe(tiktok);
    expect(pickRule([tiktok], "channel", order({ channel: "Online Store" }))).toBeNull();
    expect(pickRule([tiktok], "channel", order({ channel: null }))).toBeNull();
    const pp = rule({ kind: "gateway", gateways: ["paypal"] });
    expect(pickRule([pp], "gateway", order({ gateway: "paypal_express" }))).toBeNull();
    expect(pickRule([rule({ kind: "shipping", methods: ["express"] })], "shipping", order({ carrier: null, shippingMethod: "DHL EXPRESS" }))).not.toBeNull();
  });
});

describe("money in cents", () => {
  it("3 items × pick fee + packaging is exact to the cent", () => {
    const s: CostSettings = { ...BASE, rules: [rule({ kind: "pick", perItemCents: 45 }), rule({ kind: "packaging", fixedCents: 120 })] };
    const c = orderCosts(order({ units: 3 }), s);
    const pick = c.lines.find((l) => l.key === "shipping:pick")!;
    const pack = c.lines.find((l) => l.key === "shipping:packaging")!;
    expect(toCents(pick.amount)).toBe(135);
    expect(toCents(pack.amount)).toBe(120);
    expect(pick.detail).toContain("3 items × 0.45");
    // With a packaging or pick rule the simple fulfilment cost (2.00) is not added on top.
    expect(c.lines.filter((l) => l.source === "settings" && l.key === "shipping:packaging")).toHaveLength(0);
  });

  it("percentages round half away from zero once per line", () => {
    expect(pctOfCents(3333, 2.9)).toBe(97); // 96.657
    expect(pctOfCents(1050, 5)).toBe(53); // 52.5
    expect(pctOfCents(-1050, 5)).toBe(-53);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(0.1 + 0.2)).toBe(30);
    const s: CostSettings = { ...BASE, rules: [rule({ kind: "gateway", gateways: ["shopify_payments"], percent: 2.9, fixedCents: 30 })] };
    expect(toCents(orderCosts(order({ totalPrice: 33.33 }), s).gatewayFee)).toBe(127);
    expect(orderCosts(order({ totalPrice: 0 }), s).gatewayFee).toBe(0);
  });

  it("a channel commission is a % of the order's net revenue, without the tax inside prices", () => {
    const s: CostSettings = { ...BASE, rules: [rule({ kind: "channel", channels: ["TikTok"], percent: 6 })] };
    // 119 gross incl. 19 VAT, no shipping: base 100.00 → 6.00
    const c = orderCosts(order({ channel: "TikTok", grossSales: 119, shippingCharged: 0, taxes: 19, taxesIncluded: true }), s);
    expect(c.channelFee).toBe(6);
  });

  it("an imported per-order shipping cost wins over every rule", () => {
    const s: CostSettings = { ...BASE, rules: [rule({ kind: "shipping", fixedCents: 999 })] };
    const c = orderCosts(order({ shippingOverride: 7.4 }), s);
    const ship = c.lines.find((l) => l.key === "shipping:carrier")!;
    expect(ship).toMatchObject({ amount: 7.4, source: "override", ruleId: null });
  });

  it("without rules, costs are exactly the simple settings (same as before cost rules)", () => {
    const o = order({ totalPrice: 102, gateway: "paypal", shippingMethod: "Standard" });
    const s: CostSettings = { ...BASE, gatewayFees: { paypal: { percent: 3.49, fixed: 0.49 } } };
    const c = orderCosts(o, s);
    expect(c.shipping).toBe(5 + 2);
    expect(c.gatewayFee).toBe((102 * 3.49) / 100 + 0.49);
    expect(c.unmatched).toEqual([]);
  });
});

describe("dated rules and expenses", () => {
  const nov = Array.from({ length: 30 }, (_, i) => order({ id: `n${i}`, day: `2026-11-${String(i + 1).padStart(2, "0")}` }));
  const ads = nov.map((o, i) => ({ day: o.day, campaignId: "c", campaignName: "c", adsetId: "s", adsetName: "s", adId: "a", adName: "a", spend: 10 + i, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0 }));
  const range = { from: "2026-11-01", to: "2026-11-30" };

  it("a rule dated 1 Dec leaves November profit unchanged", () => {
    const before = summarize(nov, [], ads, BASE, range);
    const dec = rule({ kind: "shipping", fixedCents: 10_000, effectiveFrom: "2026-12-01" });
    const after = summarize(nov, [], ads, { ...BASE, rules: [dec] }, range);
    expect(after.netProfit).toBe(before.netProfit);
    expect(orderCosts(order({ day: "2026-12-01" }), { ...BASE, rules: [dec] }).shipping).toBe(100 + 2);
  });

  it("an agency fee of 10 % of ad spend moves with each day's spend", () => {
    const agency: Expense = { id: 1, name: "Agency", kind: "ad_spend_pct", amount: 0, percent: 10, recurrence: "monthly", startDate: "2026-11-01", endDate: null, channel: null };
    const s: CostSettings = { ...BASE, expenses: [agency] };
    const total = ads.reduce((n, a) => n + a.spend, 0);
    const sum = summarize(nov, [], ads, s, range);
    expect(sum.expenses).toBeCloseTo(total * 0.1, 10);
    const day1 = summarize(nov.slice(0, 1), [], ads.slice(0, 1), s, { from: "2026-11-01", to: "2026-11-01" });
    const day2 = summarize(nov.slice(1, 2), [], ads.slice(1, 2), s, { from: "2026-11-02", to: "2026-11-02" });
    expect(day1.expenses).toBeCloseTo(1.0, 10);
    expect(day2.expenses).toBeCloseTo(1.1, 10);
    // Only one channel's spend when the expense names it.
    expect(expenseOnDay({ ...agency, channel: "google" }, "2026-11-01", { adSpend: { meta: 50, google: 20 }, netRevenue: 0 })).toBe(2);
  });

  it("a recurring expense ending mid-month is prorated over the month's real days", () => {
    const rent: Expense = { id: 2, name: "Rent", kind: "fixed", amount: 300, percent: 0, recurrence: "monthly", startDate: "2026-01-01", endDate: "2026-11-15", channel: null };
    const r = expensesForRange([rent], "2026-11-01", "2026-11-30", new Map());
    expect(r.total).toBeCloseTo(150, 10);
    // February has 28 days: a full month is still exactly 300.
    expect(expensesForRange([rent], "2026-02-01", "2026-02-28", new Map()).total).toBeCloseTo(300, 10);
    const once: Expense = { ...rent, recurrence: "once", startDate: "2026-11-10", endDate: null, amount: 1200 };
    expect(expensesForRange([once], "2026-11-01", "2026-11-09", new Map()).total).toBe(0);
    expect(expensesForRange([once], "2026-11-01", "2026-11-30", new Map()).total).toBe(1200);
    const yearly: Expense = { ...rent, recurrence: "yearly", amount: 365, endDate: null };
    expect(expensesForRange([yearly], "2026-11-01", "2026-11-30", new Map()).total).toBeCloseTo(30, 10);
  });

  it("expenses count in fixed costs and net profit, and daily points add up to the range", () => {
    const rent: Expense = { id: 3, name: "Rent", kind: "fixed", amount: 3000, percent: 0, recurrence: "monthly", startDate: "2026-01-01", endDate: null, channel: null };
    const s: CostSettings = { ...BASE, expenses: [rent] };
    const sum = summarize(nov, [], ads, s, range);
    expect(sum.fixedCosts).toBeCloseTo(3000, 8);
    const base = summarize(nov, [], ads, BASE, range);
    expect(sum.netProfit).toBeCloseTo(base.netProfit - 3000, 8);
  });
});

describe("receipts name the rule behind each cost", () => {
  it("shipping, pick and fee lines carry the rule id; the receipt still adds up", () => {
    const ship = rule({ kind: "shipping", name: "DHL zone 2", countries: ["DE"], fixedCents: 740 });
    const fee = rule({ kind: "gateway", name: "Shopify Payments", gateways: ["shopify_payments"], percent: 2.9, fixedCents: 30 });
    const s: CostSettings = { ...BASE, rules: [ship, fee] };
    const r = orderReceipt(
      { name: "#1", day: "2026-11-20", grossSales: 100, discounts: 0, shippingCharged: 6, taxes: 0, taxesIncluded: false, totalPrice: 106, gateway: "shopify_payments", shippingMethod: "DHL", country: "DE", weightGrams: 1200 },
      [{ id: "l1", title: "Kit", variantTitle: null, quantity: 1, unitPrice: 100, discount: 0, refundedQuantity: 0, cost: { unitCost: 30, source: "ledger" } }],
      [],
      s,
      { adSpend: 0, orders: 1 },
    );
    const line = r.lines.find((l) => l.key === "shipping:carrier")!;
    expect(line.detail).toBe(`DHL zone 2, DE, 1.20 kg, DHL: 7.40 → 7.40 (rule #${ship.id})`);
    expect(line.ruleId).toBe(ship.id);
    expect(r.lines.find((l) => l.key === "fees:gateway")!.ruleId).toBe(fee.id);
    // Fulfilment from settings (no packaging rule): 2.00
    const costs = r.lines.filter((l) => l.key.startsWith("shipping:") || l.key.startsWith("fees:")).reduce((n, l) => n + l.value, 0);
    expect(r.contributionBeforeAds).toBeCloseTo(106 - 30 + costs, 10);
    expect(toCents(-costs)).toBe(740 + 200 + pctOfCents(10600, 2.9) + 30);
  });
});

describe("imports are idempotent", () => {
  const csv = "name,countries,methods,min_kg,max_kg,fixed,per_kg\nDHL zone 2,EU,DHL,0,2,\"19,80\",0\nDHL zone 2,EU,DHL,2,10,19.80,4.40\nDHL zone 2,EU,DHL,2,10,19.80,4.40\n";

  it("a rate table collapses duplicate rows and keys each row the same way every time", () => {
    const a = readRateRecords(parseCsv(csv));
    expect(a.errors).toEqual([]);
    expect(a.rows).toHaveLength(2);
    expect(a.rows[0]).toMatchObject({ kind: "shipping", fixedCents: 1980, minGrams: 0, maxGrams: 2000 });
    expect(a.rows.map((r) => r.importKey)).toEqual(readRateRecords(parseCsv(csv)).rows.map((r) => r.importKey));
    expect(readRateRecords(parseCsv("name,max_kg,min_kg\nX,1,2\n")).errors[0]).toContain("max_kg must be above min_kg");
  });

  it("the rate table export reads back as the same rules", () => {
    const rows = readRateRecords(parseCsv(csv)).rows.map((r, i) => ({ ...r, id: i + 1 }));
    const again = readRateRecords(parseCsv(toCsv([[...RATE_CSV_HEADER], ...rows.map(rateCsvRow)]))).rows;
    expect(again.map((r) => r.importKey)).toEqual(rows.map((r) => r.importKey));
    expect(again.map((r) => [r.fixedCents, r.perKgCents])).toEqual(rows.map((r) => [r.fixedCents, r.perKgCents]));
  });

  it("per-order shipping costs: last row per order wins, order names normalised", () => {
    const { rows, errors } = readShippingCostRecords(parseCsv("order,shipping_cost\n#1001,7.40\n1001,7.50\n#1002,\"€ 4,80\"\n,1\n"));
    expect(rows).toEqual([
      { order: "#1001", amount: 7.5 },
      { order: "#1002", amount: 4.8 },
    ]);
    expect(errors).toHaveLength(1);
    expect(normaliseOrderRef("gid://shopify/Order/5")).toBe("gid://shopify/Order/5");
  });

  describe("in the database (PGlite)", () => {
    let db: Db;
    beforeAll(async () => {
      const pg = drizzle(new PGlite(), { schema });
      await migrate(pg, { migrationsFolder: "./drizzle" });
      db = pg as unknown as Db;
    });

    it("importing the same shipping rate CSV twice leaves the rules and the totals unchanged (the Triple Whale bug)", async () => {
      const { rows } = readRateRecords(parseCsv(csv));
      await upsertRateRules(db, 1, rows);
      const once = await db.select().from(schema.costRules).where(eq(schema.costRules.storeId, 1));
      await upsertRateRules(db, 1, rows);
      await upsertRateRules(db, 1, readRateRecords(parseCsv(csv)).rows);
      const twice = await db.select().from(schema.costRules).where(eq(schema.costRules.storeId, 1));
      expect(twice).toHaveLength(2);
      expect(twice.map((r) => r.id).sort()).toEqual(once.map((r) => r.id).sort());
      // A changed price updates the same rule; another store is untouched.
      await upsertRateRules(db, 1, readRateRecords(parseCsv(csv.replaceAll("19.80,4.40", "21.00,4.40"))).rows);
      const updated = await db.select().from(schema.costRules).where(and(eq(schema.costRules.storeId, 1), eq(schema.costRules.minGrams, 2000)));
      expect(updated).toHaveLength(1);
      expect(updated[0]!.fixedCents).toBe(2100);
      await upsertRateRules(db, 2, rows);
      expect((await db.select({ n: count() }).from(schema.costRules))[0]!.n).toBe(4);
    });

    it("importing the same per-order shipping costs twice does not double them", async () => {
      const entries = new Map([
        ["gid://shopify/Order/1", 7.4],
        ["gid://shopify/Order/2", 12.15],
      ]);
      await upsertShippingOverrides(db, 1, entries);
      await upsertShippingOverrides(db, 1, entries);
      const [t] = await db.select({ n: count(), total: sum(schema.orderCostOverrides.shippingCost) }).from(schema.orderCostOverrides).where(eq(schema.orderCostOverrides.storeId, 1));
      expect(t!.n).toBe(2);
      expect(Number(t!.total)).toBeCloseTo(19.55, 10);
      await upsertShippingOverrides(db, 1, new Map([["gid://shopify/Order/1", 8]]));
      const [u] = await db.select({ total: sum(schema.orderCostOverrides.shippingCost) }).from(schema.orderCostOverrides).where(eq(schema.orderCostOverrides.storeId, 1));
      expect(Number(u!.total)).toBeCloseTo(20.15, 10);
    });
  });
});

describe("rule and expense forms", () => {
  it("reads a shipping rule with groups, decimal commas and a weight band", () => {
    const r = readRuleForm({ kind: "shipping", name: " DHL zone 2 ", countries: "eu, ch", methods: "DHL, dhl", minKg: "2", maxKg: "5", fixed: "5,20", perKg: "1.1", priority: "" });
    expect(r).toMatchObject({ name: "DHL zone 2", priority: 100, minGrams: 2000, maxGrams: 5000, fixedCents: 520, perKgCents: 110, methods: ["DHL", "dhl"] });
    expect(r.countries).toContain("CH");
    expect(r.countries).toContain("DE");
  });
  it("refuses nonsense", () => {
    expect(() => readRuleForm({ kind: "shipping", name: "x", countries: "Germany" })).toThrow(/two-letter/);
    expect(() => readRuleForm({ kind: "gateway", name: "x", percent: "2" })).toThrow(/gateway/);
    expect(() => readRuleForm({ kind: "shipping", name: "x", minKg: "5", maxKg: "2" })).toThrow();
    expect(() => readRuleForm({ kind: "shipping", name: "x", effectiveFrom: "2026-12-01", effectiveTo: "2026-11-01" })).toThrow();
  });
  it("clears fields that mean nothing for the kind", () => {
    const r = readRuleForm({ kind: "pick", name: "Pick", perItem: "0.45", perKg: "9", percent: "5", minKg: "1" });
    expect(r).toMatchObject({ perItemCents: 45, perKgCents: 0, percent: 0, minGrams: null });
  });
  it("reads expenses", () => {
    expect(readExpenseForm({ name: "Agency", kind: "ad_spend_pct", percent: "10", startDate: "2026-11-01", channel: "meta" })).toMatchObject({ kind: "ad_spend_pct", percent: 10, amount: 0, channel: "meta" });
    expect(() => readExpenseForm({ name: "Rent", kind: "fixed", amount: "", startDate: "2026-11-01" })).toThrow(/amount/);
  });
});

describe("Shopify order details for rules", () => {
  it("parses weight, ship-to country, sales channel and carrier", () => {
    const { orders } = parseOrdersPage(ordersPage1);
    expect(orders[0]!.order).toMatchObject({ weightGrams: 2400, shipCountry: "DE", salesChannel: "Online Store", shippingCarrier: "dhl-express" });
    expect(orders[1]!.order).toMatchObject({ weightGrams: null, shipCountry: null });
    expect(salesChannelOf({ app: null, sourceName: "pos" })).toBe("Point of Sale");
    expect(carrierOf({ source: "shopify" })).toBeNull();
    expect(weightOf({ totalWeight: "0" })).toBe(0);
  });
  it("falls back to a query without the address when Shopify refuses it", () => {
    expect(ORDERS_QUERY).toContain("shippingAddress { countryCodeV2 }");
    expect(ORDERS_QUERY_NO_ADDRESS).not.toContain("shippingAddress");
    expect(isAddressAccessError("Shopify GraphQL error: This app is not approved to access the ShippingAddress object. See https://shopify.dev/docs/apps/launch/protected-customer-data")).toBe(true);
    expect(isAddressAccessError("Shopify GraphQL error: Field 'foo' doesn't exist")).toBe(false);
  });
});

describe("accounting export", () => {
  const p: MonthlyPnl = {
    month: "2026-11",
    range: { from: "2026-11-01", to: "2026-11-30" },
    partial: false,
    currency: "USD",
    netProfit: 23.45,
    taxByCountry: [{ country: "US", collected: 10, refunded: 1 }],
    lines: [
      { section: "Revenue", line: "Gross sales", amount: 1000, account: "sales" },
      { section: "Revenue", line: "Shipping charged", amount: 50, account: "shipping_income" },
      { section: "Revenue", line: "Discounts", amount: -100, account: "discounts" },
      { section: "Revenue", line: "Refunds (ex tax)", amount: -20.01, account: "refunds" },
      { section: "Result", line: "Net revenue", amount: 929.99, account: null },
      { section: "Cost of goods", line: "Cost of goods sold", amount: -300.33, account: "cogs" },
      { section: "Fulfilment", line: "Shipping (carrier)", amount: -80.2, account: "freight" },
      { section: "Fees", line: "Payment fees", amount: -30.01, account: "merchant_fees" },
      { section: "Marketing", line: "Ad spend: Meta", amount: -400, account: "advertising" },
      { section: "Operating expenses", line: "Rent", amount: -96, account: "expenses" },
      { section: "Result", line: "Net profit", amount: 23.45, account: null },
      { section: "Memo", line: "Orders", amount: 12, account: null },
    ],
  };

  it("the journal balances to the cent and the clearing line carries the net profit", () => {
    const j = journalLines(p);
    expect(j.reduce((n, l) => n + l.cents, 0)).toBe(0);
    expect(j.at(-1)).toMatchObject({ account: "clearing", cents: 2345 });
    expect(j.find((l) => l.account === "sales")!.cents).toBe(-100000);
    expect(j.find((l) => l.account === "discounts")!.cents).toBe(10000);
  });

  it("QuickBooks and Xero files have the documented columns and balance", () => {
    const q = quickbooksRows(p);
    expect(q[0]).toEqual([...QBO_COLUMNS]);
    const debits = q.slice(1).reduce((n, r) => n + Math.round(Number(r[3] || 0) * 100), 0);
    const credits = q.slice(1).reduce((n, r) => n + Math.round(Number(r[4] || 0) * 100), 0);
    expect(debits).toBe(credits);
    const x = xeroRows(p);
    expect(x[0]).toEqual([...XERO_COLUMNS]);
    expect(x.slice(1).reduce((n, r) => n + Math.round(Number(r[5]) * 100), 0)).toBe(0);
    expect(toCsv(x)).not.toMatch(/'-/);
    const plain = plainRows(p);
    expect(plain[0]).toEqual(["Month", "Section", "Line", "Amount", "Currency"]);
    expect(plain.find((r) => r[2] === "Net profit")![3]).toBe(23.45);
  });
});
