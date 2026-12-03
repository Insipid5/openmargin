import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { money } from "@/lib/format";
import { summarize, type AdFact, type CostSettings, type OrderFact } from "@/lib/metrics";
import { overviewHeroProps } from "@/lib/overview-hero";
import { THEME_IDS } from "@/themes/registry";
import { slotsFor } from "@/themes/slots";

const costs: CostSettings = {
  paymentFeePercent: 2.9,
  paymentFeeFixed: 0.3,
  gatewayFees: {},
  fulfilmentCostPerOrder: 150,
  shippingRates: { Standard: 400 },
  shippingCostFromCharged: false,
  monthlyFixedCosts: 30_000,
};

const order = (i: number, o: Partial<OrderFact> = {}): OrderFact => ({
  id: `o${i}`,
  day: `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`,
  customerId: `c${i}`,
  isNewCustomer: i % 3 !== 0,
  grossSales: 1200 + i * 37,
  discounts: i % 4 === 0 ? 120 : 0,
  shippingCharged: 300,
  taxes: 240,
  gateway: "shopify_payments",
  shippingMethod: "Standard",
  totalPrice: 1500,
  cogs: 380 + i * 5,
  units: 2,
  ...o,
});

const ad = (day: string, spend: number): AdFact => ({
  day,
  campaignId: "c",
  campaignName: "Prospecting",
  adsetId: "s",
  adsetName: "S",
  adId: "a",
  adName: "A",
  spend,
  impressions: 1000,
  clicks: 20,
  purchases: 1,
  purchaseValue: spend * 2,
} as AdFact);

/** Every money string the hero prints next to the words "Net profit" or "kept"/"lost". */
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;|&#\d+;/g, " ").replace(/\s+/g, " ");

describe("Overview hero: every theme shows the metrics engine's net profit", () => {
  const orders = Array.from({ length: 24 }, (_, i) => order(i));
  const ads = Array.from({ length: 30 }, (_, i) => ad(`2026-11-${String(1 + (i % 28)).padStart(2, "0")}`, 180 + i));
  const cur = summarize(orders, [{ day: "2026-11-20", orderId: "o5", amount: 400, cogsReversed: 100 }], ads, costs, 30);
  const props = overviewHeroProps({
    store: "Test",
    from: "2026-11-01",
    to: "2026-11-30",
    days: 30,
    currency: "RSD",
    cur,
    delta: 0.1,
    topProducts: [],
    losing: { count: 0, profit: 0 },
    daily: [{ day: "2026-11-01", netProfit: cur.netProfit }],
  });

  it("the lines add up to the engine's net profit", () => {
    expect(props.lines.reduce((n, l) => n + l.value, 0)).toBeCloseTo(cur.netProfit, 6);
    expect(props.netProfit).toBe(cur.netProfit);
    expect(props.margin).toBe(cur.margin);
  });

  for (const id of THEME_IDS) {
    it(`${id}: the hero figure is net profit (${"engine"}), never another number`, () => {
      const html = renderToStaticMarkup(createElement(slotsFor(id).OverviewHero, props));
      const figure = money(cur.netProfit, "RSD", { cents: false });
      expect(text(html)).toContain(figure.replace(/\s+/g, " "));
      // Animated figures render their final value and say so; assistive tech gets the same value.
      for (const m of html.matchAll(/data-final="([^"]+)"/g)) expect(m[1]).toBe(figure);
      // Contribution margin (before fixed costs) must not be shown as the profit figure.
      const contribution = money(cur.contributionMargin, "RSD", { cents: false });
      expect(contribution).not.toBe(figure);
      expect(html.match(/data-final="([^"]+)"/g)?.join() ?? "").not.toContain(contribution);
    });
  }

  it("Halo's ring shows the engine's figure even when a cost line is a credit (not drawn)", () => {
    const credit = { ...props, netProfit: props.netProfit + 500, lines: props.lines.map((l) => (l.label === "Fixed costs" ? { ...l, value: 500 } : l)) };
    const html = renderToStaticMarkup(createElement(slotsFor("halo").OverviewHero, credit));
    const finals = [...html.matchAll(/data-final="([^"]+)"/g)].map((m) => m[1]);
    expect(finals.length).toBeGreaterThan(0);
    for (const f of finals) expect(f).toBe(money(credit.netProfit, "RSD", { cents: false }));
  });
});
