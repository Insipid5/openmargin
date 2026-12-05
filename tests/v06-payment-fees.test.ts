import { describe, expect, it } from "vitest";
import { orderCosts, type CostRule } from "@/lib/metrics/cost-rules";
import { productProfit } from "@/lib/metrics/products";
import { restockedQuantity } from "@/lib/metrics/restock";
import type { CostSettings, OrderFact } from "@/lib/metrics/types";
import { isFeesAccessError } from "@/lib/shopify/client";
import { actualPaymentFee, parseOrder, parseRefund } from "@/lib/shopify/parse";
import { ORDERS_QUERY, ORDERS_QUERY_NO_FEES } from "@/lib/shopify/queries";

const BASE: CostSettings = {
  paymentFeePercent: 2.9,
  paymentFeeFixed: 0.3,
  gatewayFees: {},
  fulfilmentCostPerOrder: 2,
  shippingRates: { Standard: 5 },
  shippingCostFromCharged: true,
  monthlyFixedCosts: 0,
};

const gatewayRule: CostRule = {
  id: 1,
  kind: "gateway",
  name: "gateway rule",
  priority: 100,
  effectiveFrom: null,
  effectiveTo: null,
  countries: [],
  methods: [],
  channels: [],
  gateways: [],
  minGrams: null,
  maxGrams: null,
  fixedCents: 900,
  perKgCents: 0,
  perItemCents: 0,
  percent: 9,
};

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
    shippingMethod: "Standard",
    totalPrice: 106,
    cogs: 30,
    units: 3,
    ...p,
  };
}

describe("actual Shopify Payments fees", () => {
  it("uses the fee Shopify charged over rules and settings", () => {
    const c = orderCosts(order({ actualPaymentFee: 3.21 }), { ...BASE, rules: [gatewayRule] });
    expect(c.gatewayFee).toBeCloseTo(3.21, 6);
    expect(c.lines.find((l) => l.key === "fees:gateway")!.source).toBe("shopify");
    expect(c.unmatched).not.toContain("gateway");
  });

  it("falls back to the estimate when Shopify reported no fee", () => {
    const c = orderCosts(order({ gateway: "paypal", actualPaymentFee: null }), BASE);
    expect(c.gatewayFee).toBeCloseTo(106 * 0.029 + 0.3, 6);
    expect(c.lines.find((l) => l.key === "fees:gateway")!.source).toBe("settings");
  });

  it("sums fees on successful sales and captures in the order currency", () => {
    const tx = (kind: string, status: string, amount: string, currencyCode = "USD") => ({
      kind,
      status,
      gateway: "shopify_payments",
      fees: [{ amount: { amount, currencyCode } }],
    });
    expect(actualPaymentFee({ currencyCode: "USD", transactions: [tx("AUTHORIZATION", "SUCCESS", "9"), tx("CAPTURE", "SUCCESS", "1.75"), tx("SALE", "FAILURE", "5")] })).toBe(1.75);
    expect(actualPaymentFee({ currencyCode: "USD", transactions: [{ kind: "SALE", status: "SUCCESS", gateway: "paypal" }] })).toBeNull();
    expect(actualPaymentFee({ currencyCode: "USD", transactions: [tx("SALE", "SUCCESS", "2", "EUR")] })).toBeNull();
  });

  it("asks for fees, and can read orders without them", () => {
    expect(ORDERS_QUERY).toMatch(/fees \{ amount \{ amount currencyCode \} \}/);
    expect(ORDERS_QUERY_NO_FEES).not.toMatch(/fees \{/);
    expect(isFeesAccessError("Field 'fees' doesn't exist on type 'OrderTransaction'")).toBe(true);
    expect(isFeesAccessError("Access denied for fees field.")).toBe(true);
    expect(isFeesAccessError("Throttled")).toBe(false);
  });
});

describe("0.6.0 migration", () => {
  it("adds the nullable payment_fee column to orders, after 0009", async () => {
    const { readFileSync } = await import("node:fs");
    const journal = JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] };
    expect(journal.entries.map((e) => e.tag).slice(9, 11)).toEqual(["0009_switch_today", "0010_payment_fee"]);
    expect(readFileSync("./drizzle/0010_payment_fee.sql", "utf8")).toMatch(/ALTER TABLE "orders" ADD COLUMN "payment_fee" numeric\(14, 2\);/);
  });
});

describe("gift cards", () => {
  const money = (amount: string) => ({ shopMoney: { amount } });
  const line = (id: string, price: string, isGiftCard = false) => ({
    id,
    title: id,
    variantTitle: null,
    sku: null,
    quantity: 1,
    isGiftCard,
    product: null,
    variant: null,
    originalUnitPriceSet: money(price),
    totalDiscountSet: null,
  });

  it("leaves gift cards sold out of sales, like Shopify's reports", () => {
    const o = parseOrder({
      id: "gid://shopify/Order/1",
      name: "#1",
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-01T10:00:00Z",
      cancelledAt: null,
      test: false,
      currencyCode: "USD",
      taxesIncluded: false,
      displayFinancialStatus: "PAID",
      paymentGatewayNames: ["shopify_payments"],
      subtotalPriceSet: money("75"),
      totalDiscountsSet: null,
      totalShippingPriceSet: money("0"),
      totalTaxSet: money("0"),
      totalPriceSet: money("75"),
      customer: null,
      shippingLines: { nodes: [] },
      transactions: [],
      lineItems: { nodes: [line("a", "25"), line("gc", "50", true)] },
      refunds: [],
    });
    expect(o.lines.map((l) => l.id)).toEqual(["a"]);
    expect(o.order.grossSales).toBe(25);
    expect(o.order.totalPrice).toBe(75);
  });

  it("does not count a refunded gift card as a refund of sales", () => {
    const r = parseRefund({
      id: "gid://shopify/Refund/1",
      createdAt: "2026-12-02T10:00:00Z",
      order: { id: "gid://shopify/Order/1" },
      totalRefundedSet: money("60"),
      refundLineItems: {
        nodes: [
          { quantity: 1, lineItem: { id: "a" }, subtotalSet: money("10"), totalTaxSet: null },
          { quantity: 1, lineItem: { id: "gc", isGiftCard: true }, subtotalSet: money("50"), totalTaxSet: null },
        ],
      },
    });
    expect(r.amount).toBe(10);
    expect(r.lines).toEqual([{ lineId: "a", quantity: 1 }]);
  });
});

describe("refunds and restocking", () => {
  it("brings cost of goods back only for units Shopify restocked", () => {
    expect(restockedQuantity({ quantity: 2, restocked: true })).toBe(2);
    expect(restockedQuantity({ quantity: 2, restocked: false })).toBe(0);
    // Refunds synced before the flag was read keep counting as restocked.
    expect(restockedQuantity({ quantity: 2 })).toBe(2);
  });

  it("reads the flag from the refund", () => {
    const r = parseRefund({
      id: "gid://shopify/Refund/2",
      createdAt: "2026-12-02T10:00:00Z",
      order: { id: "gid://shopify/Order/1" },
      totalRefundedSet: { shopMoney: { amount: "20" } },
      refundLineItems: {
        nodes: [
          { quantity: 1, restocked: false, lineItem: { id: "a" }, totalTaxSet: null },
          { quantity: 1, restocked: true, lineItem: { id: "b" }, totalTaxSet: null },
        ],
      },
    });
    expect(r.lines).toEqual([
      { lineId: "a", quantity: 1, restocked: false },
      { lineId: "b", quantity: 1, restocked: true },
    ]);
  });

  it("keeps the cost of a damaged unit that was refunded but not restocked", () => {
    const base = { productId: "p", productTitle: "Mug", variantId: "v", variantTitle: "Default", quantity: 2, netSales: 40, cogs: 16, refundedQuantity: 1 };
    const [kept] = productProfit([{ ...base, restockedQuantity: 0 }]);
    const [back] = productProfit([{ ...base, restockedQuantity: 1 }]);
    expect(kept!.cogs).toBeCloseTo(16, 6);
    expect(back!.cogs).toBeCloseTo(8, 6);
  });
});
