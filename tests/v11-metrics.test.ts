import { describe, expect, it } from "vitest";
import { generateDemoData, DEMO_COST_CHANGES, DEMO_TIP, DEMO_TIP_EVERY, prng } from "@/lib/demo/generate";
import { manualToAdFacts, parseChannel, readSpendRecords } from "@/lib/ad-spend";
import { csvCell, parseCsv, parseCsvRows, toCsv } from "@/lib/csv";
import {
  aggregateAds,
  allocateOrderCosts,
  costOnDate,
  explainBridge,
  orderReceipt,
  productBreakEven,
  productProfit,
  profitBridge,
  readCogsRecords,
  reconcileDays,
  shopifyLedgerEntries,
  summarize,
  topDrivers,
  unmatchedSpend,
  type AdFact,
  type CostSettings,
  type OrderFact,
  type Summary,
} from "@/lib/metrics";

const costs: CostSettings = {
  paymentFeePercent: 2.9,
  paymentFeeFixed: 0.3,
  gatewayFees: { paypal: { percent: 3.49, fixed: 0.49 } },
  fulfilmentCostPerOrder: 2,
  shippingRates: { Standard: 5 },
  shippingCostFromCharged: true,
  monthlyFixedCosts: 0,
};

const order = (o: Partial<OrderFact> = {}): OrderFact => ({
  id: "o1",
  day: "2026-11-01",
  customerId: "c1",
  isNewCustomer: true,
  grossSales: 100,
  discounts: 10,
  shippingCharged: 5,
  taxes: 7,
  gateway: "shopify_payments",
  shippingMethod: "Standard",
  totalPrice: 102,
  cogs: 30,
  units: 2,
  ...o,
});

const ad = (a: Partial<AdFact> = {}): AdFact => ({
  day: "2026-11-01",
  campaignId: "c",
  campaignName: "C",
  adsetId: "s",
  adsetName: "S",
  adId: "a",
  adName: "A",
  spend: 40,
  impressions: 1000,
  clicks: 10,
  purchases: 1,
  purchaseValue: 120,
  ...a,
});

type BridgeSummary = Pick<Summary, "orders" | "netRevenue" | "refunds" | "cogs" | "shippingCost" | "paymentFees" | "adSpend" | "fixedCosts">;

describe("profit bridge", () => {
  const a: BridgeSummary = { orders: 100, netRevenue: 9000, refunds: 500, cogs: 2700, shippingCost: 700, paymentFees: 290, adSpend: 2800, fixedCosts: 900 };
  const b: BridgeSummary = { orders: 120, netRevenue: 10_400, refunds: 650, cogs: 3150, shippingCost: 840, paymentFees: 330, adSpend: 3600, fixedCosts: 930 };

  it("splits sales into volume and revenue per order", () => {
    const bridge = profitBridge(a, b);
    const step = (k: string) => bridge.steps.find((s) => s.key === k)!;
    // 20 more orders × 95.00 per order before (9500 / 100)
    expect(step("volume").value).toBe(1900);
    // sales 11050 − 9500 − 1900
    expect(step("aov").value).toBe(-350);
    expect(step("refunds").value).toBe(-150);
    expect(step("ads").value).toBe(-800);
    expect(step("fixed").value).toBe(-30);
    expect(bridge.previous.netProfit).toBe(1610);
    expect(bridge.current.netProfit).toBe(1550);
    expect(bridge.change.value).toBe(-60);
  });

  it("always adds up to the change in net profit, to the cent", () => {
    const r = prng(42);
    const rand = (): BridgeSummary => ({
      orders: r.int(0, 5000),
      netRevenue: r.between(-500, 500_000),
      refunds: r.between(0, 20_000),
      cogs: r.between(0, 150_000),
      shippingCost: r.between(0, 30_000),
      paymentFees: r.between(0, 15_000),
      adSpend: r.between(0, 100_000),
      fixedCosts: r.between(0, 20_000),
    });
    for (let i = 0; i < 2000; i++) {
      const x = rand();
      const y = rand();
      if (i % 7 === 0) x.orders = 0;
      const bridge = profitBridge(x, y);
      const sum = bridge.steps.reduce((n, s) => n + s.cents, 0);
      expect(sum).toBe(bridge.change.cents);
      expect(bridge.current.cents - bridge.previous.cents).toBe(bridge.change.cents);
      for (const s of bridge.steps) expect(Number.isInteger(s.cents)).toBe(true);
      // Within a cent of the float net profit each side.
      const np = (s: BridgeSummary) => s.netRevenue - s.cogs - s.shippingCost - s.paymentFees - s.adSpend - s.fixedCosts;
      expect(Math.abs(bridge.current.netProfit - np(y))).toBeLessThan(0.051);
    }
  });

  it("matches a real summary from summarize()", () => {
    const prev = summarize([order(), order({ id: "o2", grossSales: 60 })], [], [ad()], costs, 1);
    const cur = summarize([order({ grossSales: 130 })], [{ day: "2026-11-02", orderId: "o1", amount: 20, cogsReversed: 5 }], [ad({ spend: 25 })], costs, 1);
    const bridge = profitBridge(prev, cur);
    expect(bridge.change.value).toBeCloseTo(cur.netProfit - prev.netProfit, 2);
    expect(bridge.steps.reduce((n, s) => n + s.cents, 0)).toBe(bridge.change.cents);
  });

  it("names the biggest drivers in a deterministic sentence", () => {
    const bridge = profitBridge(a, b);
    expect(topDrivers(bridge, 2).map((s) => s.key)).toEqual(["volume", "ads"]);
    expect(explainBridge(bridge, (n) => `$${n.toFixed(0)}`)).toBe(
      "Net profit fell by $60, from $1610 to $1550. Orders (volume) added $1900; Ad spend took away $800; Cost of goods took away $450.",
    );
  });
});

describe("per-product break-even", () => {
  it("computes break-even ROAS and max CPA from the product's own margin", () => {
    // 1000 sales, 100 refunded, 360 COGS, 90 shipping and fees → 450 left to spend on ads, over 20 orders.
    const r = productBreakEven({ netSales: 1000, refunds: 100, cogs: 360, orderCosts: 90, orders: 20 });
    expect(r.contributionBeforeAds).toBe(450);
    expect(r.breakEvenRoas).toBe(2);
    expect(r.maxCpa).toBe(22.5);
  });

  it("is null when the product does not cover its costs", () => {
    expect(productBreakEven({ netSales: 100, refunds: 0, cogs: 90, orderCosts: 20, orders: 3 })).toMatchObject({ breakEvenRoas: null, maxCpa: null });
  });

  it("splits an order's shipping and fees over lines by revenue", () => {
    expect(allocateOrderCosts([30, 90], 12)).toEqual([3, 9]);
    expect(allocateOrderCosts([0, 0], 10)).toEqual([5, 5]);
    expect(allocateOrderCosts([], 10)).toEqual([]);
  });

  it("productProfit counts orders per product and carries break-even to variants", () => {
    const rows = productProfit([
      { orderId: "a", productId: "p", productTitle: "P", variantId: "v1", variantTitle: "V1", quantity: 1, netSales: 50, cogs: 20, refundedQuantity: 0, orderCosts: 5 },
      { orderId: "b", productId: "p", productTitle: "P", variantId: "v1", variantTitle: "V1", quantity: 2, netSales: 100, cogs: 40, refundedQuantity: 0, orderCosts: 10 },
      { orderId: "b", productId: "p", productTitle: "P", variantId: "v2", variantTitle: "V2", quantity: 1, netSales: 50, cogs: 20, refundedQuantity: 0, orderCosts: 5 },
    ]);
    expect(rows[0]).toMatchObject({ orders: 2, orderCosts: 20, contributionBeforeAds: 100, breakEvenRoas: 2, maxCpa: 50 });
    expect(rows[0]!.variants.find((v) => v.id === "v1")).toMatchObject({ orders: 2, contributionBeforeAds: 75 });
  });
});

describe("reconcile with Shopify", () => {
  it("finds days where order totals differ from net revenue + tax, with the orders behind them", () => {
    const rows = reconcileDays(
      [
        order({ id: "ok" }),
        order({ id: "tip", day: "2026-11-02", totalPrice: 105 }),
        order({ id: "vat", day: "2026-11-03", taxesIncluded: true, taxes: 15, totalPrice: 95 }),
      ],
      [{ day: "2026-11-02", orderId: "tip", amount: 30, tax: 2.1, cogsReversed: 0 }],
    );
    expect(rows).toEqual([{ day: "2026-11-02", ours: 69.9, shopify: 72.9, difference: 3, orderIds: ["tip"] }]);
  });

  it("lists Meta spend on days with no orders", () => {
    expect(unmatchedSpend([order()], [ad(), ad({ day: "2026-10-31", spend: 12.345 }), ad({ day: "2026-10-31", adId: "b", spend: 1 })])).toEqual([{ day: "2026-10-31", spend: 13.35 }]);
  });
});

describe("dated COGS", () => {
  const entries = [
    { effectiveFrom: "2026-06-01", unitCost: 10 },
    { effectiveFrom: "2026-09-01", unitCost: 12 },
  ];
  const fallback = { snapshot: 9, shopify: 13, unitPrice: 40, defaultCogsPercent: 30 };

  it("uses the latest entry on or before the order day", () => {
    expect(costOnDate(entries, "2026-09-01", fallback)).toEqual({ unitCost: 12, source: "ledger", effectiveFrom: "2026-09-01" });
    expect(costOnDate(entries, "2026-08-31", fallback)).toEqual({ unitCost: 10, source: "ledger", effectiveFrom: "2026-06-01" });
  });

  it("falls back to the snapshot, then the earliest entry, then Shopify, then the default %", () => {
    expect(costOnDate(entries, "2026-05-01", fallback).source).toBe("snapshot");
    expect(costOnDate(entries, "2026-05-01", { ...fallback, snapshot: null })).toEqual({ unitCost: 10, source: "backfill", effectiveFrom: "2026-06-01" });
    expect(costOnDate([], "2026-05-01", { ...fallback, snapshot: null })).toEqual({ unitCost: 13, source: "shopify" });
    expect(costOnDate([], "2026-05-01", { ...fallback, snapshot: null, shopify: null })).toEqual({ unitCost: 12, source: "default" });
  });

  it("adds a Shopify entry only when the Shopify cost changed or the variant has none", () => {
    const page = [
      { id: "same", unitCost: 10 },
      { id: "changed", unitCost: 11 },
      { id: "new", unitCost: 5 },
      { id: "noCost", unitCost: null },
      { id: "manualOnly", unitCost: 8 },
    ];
    const previous = new Map<string, number | null>([
      ["same", 10],
      ["changed", 10],
      ["noCost", null],
      ["manualOnly", 8],
    ]);
    const entries = shopifyLedgerEntries(page, previous, new Set(["same", "changed", "manualOnly"]), "2026-12-02");
    expect(entries.map((e) => e.variantId)).toEqual(["changed", "new"]);
    expect(entries[0]).toEqual({ variantId: "changed", effectiveFrom: "2026-12-02", unitCost: 11, source: "shopify" });
  });

  it("reads the CSV import, skipping blank template rows and reporting bad lines", () => {
    const { rows, errors } = readCogsRecords(
      parseCsv("variant_id,sku,product,variant,effective_from,unit_cost\nv1,,P,,2026-11-01,$12.50\n,SKU-2,P,,2026-11-01,\n,,P,,2026-11-01,3\nv3,,P,,11/01/2026,3\nv4,,P,,2026-11-01,-2\n"),
    );
    expect(rows).toEqual([{ variantId: "v1", sku: null, effectiveFrom: "2026-11-01", unitCost: 12.5 }]);
    expect(errors).toEqual([
      "Line 4: needs variant_id or sku.",
      "Line 5: effective_from must be a date like 2026-01-31.",
      "Line 6: unit_cost must be a number of 0 or more.",
    ]);
  });
});

describe("order receipt", () => {
  it("walks from gross sales to profit and every step adds up", () => {
    const r = orderReceipt(
      { name: "#1001", day: "2026-11-01", grossSales: 100, discounts: 10, shippingCharged: 5, taxes: 7, taxesIncluded: false, totalPrice: 102, gateway: "paypal", shippingMethod: "Standard" },
      [
        { id: "l1", title: "Kit", variantTitle: "Black", quantity: 2, unitPrice: 50, discount: 10, cost: { unitCost: 14, source: "ledger", effectiveFrom: "2026-10-01" }, refundedQuantity: 1 },
      ],
      [{ day: "2026-11-05", amount: 45, tax: 3.15 }],
      costs,
      { adSpend: 300, orders: 10 },
    );
    expect(r.netRevenue).toBe(50);
    expect(r.cogs).toBe(14);
    const fee = 102 * 0.0349 + 0.49;
    expect(r.contributionBeforeAds).toBeCloseTo(50 - 14 - 7 - fee, 10);
    expect(r.adShare).toBe(30);
    const sum = r.lines.filter((l) => l.kind !== "subtotal").reduce((n, l) => n + l.value, 0);
    expect(sum).toBeCloseTo(r.profitAfterAds, 10);
    expect(r.lines.find((l) => l.key === "fees")!.detail).toBe("paypal: 3.49% × 102.00 + 0.49");
    expect(r.lines.find((l) => l.key === "cogs:l1")!.detail).toContain("COGS ledger from 2026-10-01");
  });
});

describe("CSV", () => {
  it("parses quotes, doubled quotes, CRLF and a BOM", () => {
    expect(parseCsvRows('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
    expect(parseCsv("Date,Conversion Value\n2026-11-01,5")).toEqual([{ date: "2026-11-01", conversion_value: "5" }]);
  });

  it("neutralises spreadsheet formulas in text cells", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(-5)).toBe("-5");
    expect(toCsv([["a,b", null, 1.5]])).toBe('"a,b",,1.5\n');
  });
});

describe("manual ad spend", () => {
  it("validates rows, maps channel names and adds up duplicates", () => {
    const { rows, errors } = readSpendRecords(
      parseCsv("date,channel,spend,conversions,conversion_value\n2026-11-01,Google Ads,100,2,250\n2026-11-01,google,20.5,,\n2026-11-02,Microsoft Ads,5,,\n2026-11-02,snapchat,5,,\n2026-11-03,tiktok,-1,,\n"),
    );
    expect(rows).toEqual([
      { date: "2026-11-01", channel: "google", spend: 120.5, conversions: 2, conversionValue: 250 },
      { date: "2026-11-02", channel: "bing", spend: 5, conversions: null, conversionValue: null },
    ]);
    expect(errors).toHaveLength(2);
    expect(parseChannel("Pinterest")).toBe("pinterest");
  });

  it("uses the default channel when the CSV has no channel column", () => {
    expect(readSpendRecords(parseCsv("Day,Cost\n2026-11-01,12"), "tiktok").rows[0]).toMatchObject({ channel: "tiktok", spend: 12 });
  });

  it("counts in blended metrics but not in Meta ROAS", () => {
    const manual = manualToAdFacts([{ date: "2026-11-01", channel: "google", spend: 60, conversions: 1, conversionValue: 90 }]);
    const s = summarize([order()], [], [ad({ channel: "meta" }), ...manual], costs, 1);
    expect(s.adSpend).toBe(100);
    expect(s.metaSpend).toBe(40);
    expect(s.metaRoas).toBe(3);
    expect(s.platformPurchaseValue).toBe(210);
    expect(s.mer).toBeCloseTo(s.netRevenue / 100, 10);
    const rows = aggregateAds([ad(), ...manual], "campaign", { netRevenue: 1000, contributionRateBeforeAds: 0.5 });
    expect(rows.map((r) => r.channel).sort()).toEqual(["google", "meta"]);
  });
});

describe("demo store v1.1 data", () => {
  const d = generateDemoData("2026-12-02");
  it("has dated costs that change mid-history and lines that follow them", () => {
    const steel = d.variants.find((v) => v.sku === "GRD-STL")!;
    expect(steel.unitCost).toBe(DEMO_COST_CHANGES[0]!.unitCost);
    const entries = d.cogsLedger.filter((e) => e.variantId === steel.id).map((e) => e.unitCost);
    expect(entries).toEqual([52, 47.5]);
    const costs = new Set(d.orderLines.filter((l) => l.variantId === steel.id).map((l) => l.unitCost));
    expect(costs).toEqual(new Set([52, 47.5]));
  });

  it("has manual Google and TikTok spend and some tipped orders", () => {
    expect(new Set(d.manualAdSpend.map((r) => r.channel))).toEqual(new Set(["google", "tiktok"]));
    const tipped = d.orders.filter((o) => Math.abs(o.totalPrice - (o.grossSales - o.discounts + o.shippingCharged + o.taxes)) > DEMO_TIP - 0.05);
    expect(tipped.length).toBeGreaterThan(d.orders.length / DEMO_TIP_EVERY / 2);
  });
});
