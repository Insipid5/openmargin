import { describe, expect, it } from "vitest";
import { COFFEE_PROFILE, DEMO_LOSS_DISCOUNT, generateDemoData, TEA_PROFILE } from "@/lib/demo/generate";
import { netSalesBridge, orderReceipt, type CostSettings } from "@/lib/metrics";

describe("the demo always has a loss order on its last day", () => {
  for (const [name, seed, profile] of [
    ["coffee", 20261127, COFFEE_PROFILE],
    ["tea", 20261203, TEA_PROFILE],
  ] as const) {
    for (const endDay of ["2026-12-03", "2026-12-04", "2027-01-15", "2027-06-30"]) {
      it(`${name}, ending ${endDay}: the day's first order loses money before ads`, () => {
        const d = generateDemoData(endDay, seed, profile);
        const s = d.settings;
        const costs: CostSettings = { ...s, gatewayFees: s.gatewayFees };
        const dayOrders = d.orders.slice(-60).filter((o) => o.discounts > 0 && Math.abs(o.discounts / o.grossSales - DEMO_LOSS_DISCOUNT) < 0.01);
        expect(dayOrders.length).toBeGreaterThanOrEqual(1);
        const o = dayOrders[0]!;
        const lines = d.orderLines.filter((l) => l.orderId === o.id);
        const r = orderReceipt(
          { ...o, day: endDay },
          lines.map((l) => ({
            id: l.id,
            title: l.title,
            variantTitle: l.variantTitle,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discount: l.discount,
            cost: { unitCost: l.unitCost ?? (l.unitPrice * s.defaultCogsPercent) / 100, source: l.unitCost === null ? "default" : "ledger" },
            refundedQuantity: 0,
          })),
          [],
          costs,
          { adSpend: 0, orders: 1 },
        );
        expect(r.contributionBeforeAds).toBeLessThan(0);
        expect(r.profitAfterAds).toBeLessThan(0);
      });
    }
  }
  it("is the earliest order of that day", () => {
    const d = generateDemoData("2026-12-03");
    const today = d.orders.filter((o) => o.createdAt.getTime() > d.orders.at(-1)!.createdAt.getTime() - 20 * 3_600_000);
    const loss = d.orders.find((o) => o.discounts > 0 && Math.abs(o.discounts / o.grossSales - DEMO_LOSS_DISCOUNT) < 0.01)!;
    const sameDay = today.filter((o) => o.createdAt.toISOString().slice(0, 10) === loss.createdAt.toISOString().slice(0, 10));
    expect(Math.min(...sameDay.map((o) => o.createdAt.getTime()))).toBe(loss.createdAt.getTime());
  });
});

describe("Products net sales vs Overview net revenue", () => {
  it("differ by refunds issued in the range and shipping charged, and nothing else when the data agree", () => {
    expect(netSalesBridge({ netSales: 15_655, refundsIssued: 830.5, shippingCharged: 627.5, netRevenue: 15_452 })).toEqual({ refundsIssued: 830.5, shippingCharged: 627.5, other: 0, netRevenue: 15_452 });
    expect(netSalesBridge({ netSales: 100, refundsIssued: 0, shippingCharged: 0, netRevenue: 112.5 }).other).toBe(12.5);
  });
});
