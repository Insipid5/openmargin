import { describe, expect, it } from "vitest";
import {
  aggregateAds,
  cohortLtv,
  dailySeries,
  fixedCostsForDays,
  ltvToCac,
  paymentFee,
  pctChange,
  shippingCost,
  previousRange,
  productProfit,
  resolveRange,
  summarize,
  toDayKey,
  waterfall,
  type AdFact,
  type CostSettings,
  type OrderFact,
  type RefundFact,
} from "@/lib/metrics";

const settings: CostSettings = {
  paymentFeePercent: 2.9,
  paymentFeeFixed: 0.3,
  gatewayFees: {},
  fulfilmentCostPerOrder: 5,
  shippingRates: {},
  shippingCostFromCharged: false,
  monthlyFixedCosts: 3650 / 12, // = 10 per day
};

const order = (o: Partial<OrderFact>): OrderFact => ({
  id: "o",
  day: "2026-01-01",
  customerId: "c1",
  isNewCustomer: true,
  grossSales: 100,
  discounts: 0,
  shippingCharged: 0,
  taxes: 0,
  gateway: "shopify_payments",
  shippingMethod: null,
  totalPrice: 100,
  cogs: 30,
  units: 1,
  ...o,
});

const ad = (a: Partial<AdFact>): AdFact => ({
  day: "2026-01-01",
  campaignId: "c1",
  campaignName: "Prospecting",
  adsetId: "s1",
  adsetName: "Broad",
  adId: "a1",
  adName: "UGC 1",
  spend: 0,
  impressions: 0,
  clicks: 0,
  purchases: 0,
  purchaseValue: 0,
  ...a,
});

describe("summarize", () => {
  const orders = [
    order({ id: "1", grossSales: 120, discounts: 20, shippingCharged: 10, taxes: 8, totalPrice: 118, cogs: 40, units: 2 }),
    order({ id: "2", customerId: "c2", isNewCustomer: false, grossSales: 80, totalPrice: 80, cogs: 20 }),
  ];
  const refunds: RefundFact[] = [{ day: "2026-01-01", orderId: "2", amount: 30, cogsReversed: 10 }];
  const ads = [ad({ spend: 50, purchaseValue: 250, purchases: 2 })];
  const s = summarize(orders, refunds, ads, settings, 1);

  it("computes revenue lines", () => {
    expect(s.grossSales).toBe(200);
    expect(s.discounts).toBe(20);
    expect(s.refunds).toBe(30);
    expect(s.shippingRevenue).toBe(10);
    expect(s.netRevenue).toBe(160); // 200 − 20 − 30 + 10
    expect(s.taxes).toBe(8);
    expect(s.shopifyTotalSales).toBe(168);
  });

  it("computes costs and profit", () => {
    expect(s.cogs).toBe(50); // 40 + 20 − 10 reversed
    expect(s.shippingCost).toBe(10);
    expect(s.paymentFees).toBeCloseTo(118 * 0.029 + 0.3 + 80 * 0.029 + 0.3, 6);
    expect(s.adSpend).toBe(50);
    expect(s.contributionMargin).toBeCloseTo(160 - 50 - 10 - s.paymentFees - 50, 6);
    expect(s.fixedCosts).toBeCloseTo(10, 6);
    expect(s.netProfit).toBeCloseTo(s.contributionMargin - 10, 6);
    expect(s.margin).toBeCloseTo(s.netProfit / 160, 6);
  });

  it("computes ratios", () => {
    expect(s.blendedRoas).toBeCloseTo(3.2, 6);
    expect(s.mer).toBeCloseTo(160 / 50, 6); // MER = revenue ÷ ad spend, the same as blended ROAS
    expect(s.adSpendShare).toBeCloseTo(50 / 160, 6);
    expect(s.metaRoas).toBe(5);
    expect(s.aov).toBe(90); // (200 − 20) / 2, like Shopify: before shipping and tax
    expect(s.newCustomers).toBe(1);
    expect(s.returningOrders).toBe(1);
    expect(s.cac).toBe(50);
    expect(s.ncRoas).toBeCloseTo(110 / 50, 6);
    const beforeAds = 160 - 50 - 10 - s.paymentFees;
    expect(s.breakEvenRoas).toBeCloseTo(160 / beforeAds, 6);
    // The full break-even also has to cover fixed costs, so it is higher whenever there are any.
    if (beforeAds - s.fixedCosts > 0) expect(s.fullBreakEvenMer).toBeCloseTo(160 / (beforeAds - s.fixedCosts), 6);
    else expect(s.fullBreakEvenMer).toBeNull();
    if (s.fixedCosts > 0 && s.fullBreakEvenMer !== null) expect(s.fullBreakEvenMer).toBeGreaterThan(s.breakEvenRoas!);
  });

  it("takes tax out of tax-inclusive orders and reconciles with Shopify total sales", () => {
    // EU order: 119 gross incl. 19 VAT, 5.95 shipping incl. 0.95 VAT.
    const eu = order({ id: "eu", grossSales: 119, shippingCharged: 5.95, taxes: 19.95, taxesIncluded: true, totalPrice: 124.95 });
    const refund: RefundFact = { day: "2026-01-01", orderId: "eu", amount: 10, tax: 1.9, cogsReversed: 0 };
    const t = summarize([eu], [refund], [], settings, 1);
    expect(t.includedTax).toBeCloseTo(19.95, 6);
    expect(t.netRevenue).toBeCloseTo(119 + 5.95 - 19.95 - 10, 6);
    expect(t.shopifyTotalSales).toBeCloseTo(t.netRevenue + 19.95 - 1.9, 6);
    expect(t.aov).toBeCloseTo(119 - 19.95, 6);
  });

  it("subtracts refunds of first orders from new-customer revenue", () => {
    const t = summarize([order({ id: "n" })], [{ day: "2026-01-01", orderId: "n", amount: 40, cogsReversed: 0, isNewCustomerOrder: true }], [], settings, 1);
    expect(t.newCustomerRevenue).toBe(60);
  });

  it("returns nulls instead of NaN/Infinity for an empty period", () => {
    const empty = summarize([], [], [], settings, 7);
    expect(empty.netRevenue).toBe(0);
    expect(empty.blendedRoas).toBeNull();
    expect(empty.aov).toBeNull();
    expect(empty.cac).toBeNull();
    expect(empty.margin).toBeNull();
    expect(empty.breakEvenRoas).toBeNull();
    expect(empty.fullBreakEvenMer).toBeNull();
    expect(empty.netProfit).toBeCloseTo(-70, 6);
  });
});

describe("helpers", () => {
  it("pctChange handles zero baselines and negative values", () => {
    expect(pctChange(110, 100)).toBeCloseTo(0.1);
    expect(pctChange(5, 0)).toBeNull();
    expect(pctChange(null, 3)).toBeNull();
    expect(pctChange(-50, -100)).toBeCloseTo(0.5);
  });

  it("paymentFee uses gateway overrides and skips zero-value orders", () => {
    const s = { ...settings, gatewayFees: { paypal: { percent: 3.49, fixed: 0.49 } } };
    expect(paymentFee({ totalPrice: 100, gateway: "constructor" }, s)).toBeCloseTo(3.2);
    expect(paymentFee({ totalPrice: 0, gateway: null }, s)).toBe(0);
    expect(paymentFee({ totalPrice: 100, gateway: "shopify_payments" }, s)).toBeCloseTo(3.2);
    expect(paymentFee({ totalPrice: 100, gateway: "paypal" }, s)).toBeCloseTo(3.98);
  });

  it("shippingCost uses method rates, then charged shipping, plus fulfilment", () => {
    const s = { ...settings, shippingRates: { Express: 12 }, shippingCostFromCharged: true };
    expect(shippingCost({ shippingMethod: "Express", shippingCharged: 15 }, s)).toBe(17);
    expect(shippingCost({ shippingMethod: "Standard", shippingCharged: 6 }, s)).toBe(11);
    expect(shippingCost({ shippingMethod: "Standard", shippingCharged: 6 }, settings)).toBe(5);
  });

  it("prorates fixed costs per day", () => {
    expect(fixedCostsForDays(3000, 365 / 12)).toBeCloseTo(3000);
  });

  it("toDayKey respects time zones", () => {
    const d = new Date("2026-03-01T03:00:00Z");
    expect(toDayKey(d, "UTC")).toBe("2026-03-01");
    expect(toDayKey(d, "America/New_York")).toBe("2026-02-28");
  });

  it("resolves presets, custom ranges and previous periods", () => {
    expect(resolveRange({ range: "7" }, "2026-01-31")).toEqual({ from: "2026-01-25", to: "2026-01-31", preset: 7 });
    expect(resolveRange({ range: "999" }, "2026-01-31").preset).toBe(30);
    expect(resolveRange({ from: "2026-01-01", to: "2026-02-10" }, "2026-01-31")).toEqual({
      from: "2026-01-01",
      to: "2026-01-31",
      preset: null,
    });
    expect(previousRange({ from: "2026-01-25", to: "2026-01-31" })).toEqual({ from: "2026-01-18", to: "2026-01-24" });
  });
});

describe("dailySeries", () => {
  it("fills empty days and splits fixed costs", () => {
    const series = dailySeries([order({ day: "2026-01-02" })], [], [ad({ day: "2026-01-03", spend: 20 })], settings, "2026-01-01", "2026-01-03");
    expect(series.map((p) => p.day)).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(series[0]!.netProfit).toBeCloseTo(-10);
    expect(series[1]!.orders).toBe(1);
    expect(series[2]!.adSpend).toBe(20);
  });
});

describe("waterfall", () => {
  it("bridges from gross to net profit", () => {
    const s = summarize([order({})], [], [ad({ spend: 10 })], settings, 1);
    const steps = waterfall(s);
    const total = steps.filter((x) => x.kind !== "result").reduce((sum, x) => sum + x.value, 0);
    expect(total).toBeCloseTo(steps.at(-1)!.value, 6);
    expect(steps[0]!.label).toBe("Sales + shipping");
    expect(steps.some((x) => x.key === "vat")).toBe(false);
  });

  it("adds a tax step for tax-inclusive orders and still adds up", () => {
    const s = summarize([order({ grossSales: 119, taxes: 19, taxesIncluded: true })], [], [], settings, 1);
    const steps = waterfall(s);
    expect(steps.find((x) => x.key === "vat")?.value).toBe(-19);
    const total = steps.filter((x) => x.kind !== "result").reduce((sum, x) => sum + x.value, 0);
    expect(total).toBeCloseTo(steps.at(-1)!.value, 6);
  });
});

describe("cohortLtv", () => {
  const orders = [
    { customerId: "a", day: "2026-01-05", netRevenue: 100 },
    { customerId: "a", day: "2026-01-20", netRevenue: 50 }, // within 30
    { customerId: "a", day: "2026-03-01", netRevenue: 40 }, // day 56 → within 60
    { customerId: "b", day: "2026-01-10", netRevenue: 60 },
    { customerId: "c", day: "2026-02-03", netRevenue: 80 },
  ];

  it("groups by first-order month and accumulates windows", () => {
    const rows = cohortLtv(orders, "2026-12-31");
    expect(rows.map((r) => r.cohort)).toEqual(["2026-01", "2026-02"]);
    const jan = rows[0]!;
    expect(jan.customers).toBe(2);
    expect(jan.firstOrderValue).toBe(80);
    expect(jan.ltv[30]).toBe(105); // (150 + 60) / 2
    expect(jan.ltv[60]).toBe(125);
    expect(jan.ltv[90]).toBe(125);
    expect(jan.repeatRate90).toBe(0.5);
  });

  it("hides windows that have not elapsed", () => {
    const rows = cohortLtv(orders, "2026-02-20");
    expect(rows[0]!.ltv[30]).toBe(105);
    expect(rows[0]!.ltv[60]).toBeNull();
    expect(rows[1]!.ltv[30]).toBeNull();
  });

  it("uses Shopify's first-order date and skips customers older than the synced history", () => {
    const rows = cohortLtv(
      [
        // d's first order (per Shopify) was in 2025, before the synced history: left out.
        { customerId: "d", day: "2026-01-07", firstOrderDay: "2025-08-01", netRevenue: 70 },
        { customerId: "e", day: "2026-01-08", firstOrderDay: "2026-01-08", netRevenue: 30 },
      ],
      "2026-12-31",
      "2026-01-01",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ cohort: "2026-01", customers: 1, firstOrderValue: 30 });
  });

  it("ltvToCac", () => {
    expect(ltvToCac(120, 40)).toBe(3);
    expect(ltvToCac(null, 40)).toBeNull();
    expect(ltvToCac(120, 0)).toBeNull();
  });
});

describe("productProfit", () => {
  it("aggregates variants and reverses refunded units", () => {
    const rows = productProfit([
      { productId: "p1", productTitle: "Mug", variantId: "v1", variantTitle: "Black", quantity: 4, netSales: 80, cogs: 20, refundedQuantity: 1 },
      { productId: "p1", productTitle: "Mug", variantId: "v2", variantTitle: "White", quantity: 1, netSales: 20, cogs: 5, refundedQuantity: 0 },
      { productId: "p2", productTitle: "Pen", variantId: "v3", variantTitle: "Default", quantity: 10, netSales: 30, cogs: 25, refundedQuantity: 0 },
    ]);
    const mug = rows[0]!;
    expect(mug.title).toBe("Mug");
    expect(mug.units).toBe(4);
    expect(mug.refunds).toBe(20);
    expect(mug.cogs).toBe(20);
    expect(mug.grossProfit).toBe(60);
    expect(mug.refundRate).toBe(0.2);
    expect(mug.variants.map((v) => v.title)).toEqual(["Black", "White"]);
    expect(rows[1]!.margin).toBeCloseTo(5 / 30);
  });
});

describe("aggregateAds", () => {
  const rows = [
    ad({ campaignId: "c1", adId: "a1", spend: 100, purchaseValue: 400, purchases: 4, clicks: 50, impressions: 1000 }),
    ad({ campaignId: "c1", adId: "a2", day: "2026-01-02", spend: 100, purchaseValue: 200, purchases: 2 }),
    ad({ campaignId: "c2", campaignName: "Retargeting", adId: "a3", spend: 50, purchaseValue: 400, purchases: 4 }),
  ];
  const store = { netRevenue: 500, contributionRateBeforeAds: 0.5 };

  it("never scales Meta's purchase value up", () => {
    // Meta claims 1,000; the store took in 5,000 (organic, email, returning): no scaling.
    const [c1] = aggregateAds(rows, "campaign", { netRevenue: 5000, contributionRateBeforeAds: 0.5 });
    expect(c1!.adjustedRoas).toBeCloseTo(c1!.metaRoas!);
  });

  it("aggregates and caps at store revenue", () => {
    const [c1, c2] = aggregateAds(rows, "campaign", store);
    expect(c1!.id).toBe("c1");
    expect(c1!.spend).toBe(200);
    expect(c1!.metaRoas).toBe(3);
    expect(c1!.cpa).toBeCloseTo(200 / 6);
    expect(c1!.ctr).toBeCloseTo(0.05);
    // scale = 500 / 1000 = 0.5
    expect(c1!.adjustedRoas).toBeCloseTo(1.5);
    expect(c1!.estimatedProfit).toBeCloseTo(300 * 0.5 - 200);
    expect(c2!.adjustedRoas).toBeCloseTo(4);
  });

  it("aggregates to ad level with parents", () => {
    const adsRows = aggregateAds(rows, "ad", store);
    expect(adsRows).toHaveLength(3);
    expect(adsRows[0]!.parentName).toBe("Broad");
  });

  it("handles no purchase value", () => {
    const [c] = aggregateAds([ad({ spend: 10 })], "campaign", store);
    expect(c!.metaRoas).toBe(0);
    expect(c!.adjustedRoas).toBeNull();
  });
});
