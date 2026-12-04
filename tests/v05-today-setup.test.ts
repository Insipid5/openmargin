import { describe, expect, it } from "vitest";
import { buildDigest, type DigestInput } from "@/lib/notify/format";
import { evaluateSetup, scopesFromWarning, type SetupInput } from "@/lib/setup/checks";
import { daysInMonth, monthProgress, pace, paceLine, requiredReturn } from "@/lib/today";

const usd = (n: number) => `$${n.toFixed(2)}`;

describe("Today: pace against the monthly goal", () => {
  it("day 10 of 30 with 4,000 kept and a 15,000 goal needs 550 a day", () => {
    const p = pace({ goal: 15_000, monthToDate: 4_000, elapsedDays: 10, daysInMonth: 30 });
    expect(p.neededPerDay).toBe(550);
    expect(p.remainingDays).toBe(20);
    expect(p.runRate).toBe(12_000);
    expect(p.forecastGap).toBe(-3_000);
    expect(p.status).toBe("behind");
    expect(p.progress).toBeCloseTo(0.2667, 4);
    expect(paceLine(p, usd)).toBe("Month to date $4000.00 of $15000.00 (27%), on pace for $12000.00. Need $550.00 a day.");
  });

  it("a met goal says reached and needs nothing more", () => {
    const p = pace({ goal: 15_000, monthToDate: 15_200, elapsedDays: 25, daysInMonth: 30 });
    expect(p.status).toBe("reached");
    expect(p.neededPerDay).toBe(0);
    expect(paceLine(p, usd)).toBe("Month to date $15200.00 of $15000.00 (101%): goal reached.");
  });

  it("without a goal there is no pacing, only the run rate", () => {
    const p = pace({ goal: null, monthToDate: 900, elapsedDays: 3, daysInMonth: 30 });
    expect(p).toMatchObject({ status: "no-goal", neededPerDay: null, progress: null, runRate: 9_000 });
    expect(paceLine(p, usd)).toBeNull();
  });

  it("the first day of a month divides by nothing", () => {
    expect(monthProgress("2026-12-01")).toEqual({ monthStart: "2026-12-01", elapsedDays: 0, remainingDays: 31, daysInMonth: 31 });
    const p = pace({ goal: 31_000, monthToDate: 0, elapsedDays: 0, daysInMonth: 31 });
    expect(p).toMatchObject({ status: "early", runRate: null, neededPerDay: 1_000, forecastGap: null });
    expect(Number.isFinite(p.monthShare)).toBe(true);
  });

  it("on pace within 2 % of the goal, ahead above it", () => {
    expect(pace({ goal: 10_000, monthToDate: 5_050, elapsedDays: 15, daysInMonth: 30 }).status).toBe("on-pace");
    expect(pace({ goal: 10_000, monthToDate: 6_000, elapsedDays: 15, daysInMonth: 30 }).status).toBe("ahead");
  });

  it("knows month lengths, leap years included", () => {
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(daysInMonth("2026-02-10")).toBe(28);
    expect(daysInMonth("2026-12-31")).toBe(31);
  });
});

describe("Today: the return today's ads need", () => {
  it("break-even and goal MER from the margin, ad budget and fixed costs", () => {
    // 40 % of revenue left after COGS, shipping and fees; 1,000 of ads and 100 fixed a day.
    expect(requiredReturn({ profitNeeded: 0, contributionRate: 0.4, adBudget: 1_000, fixedPerDay: 100 })).toEqual({ revenue: 2_750, mer: 2.75 });
    expect(requiredReturn({ profitNeeded: 550, contributionRate: 0.4, adBudget: 1_000, fixedPerDay: 100 })).toEqual({ revenue: 4_125, mer: 4.13 });
  });

  it("no ad spend: revenue only; no margin: nothing can cover it", () => {
    expect(requiredReturn({ profitNeeded: 100, contributionRate: 0.5, adBudget: 0, fixedPerDay: 0 })).toEqual({ revenue: 200, mer: null });
    expect(requiredReturn({ profitNeeded: 100, contributionRate: 0, adBudget: 10, fixedPerDay: 0 })).toEqual({ revenue: null, mer: null });
    expect(requiredReturn({ profitNeeded: 100, contributionRate: null, adBudget: 10, fixedPerDay: 0 })).toEqual({ revenue: null, mer: null });
  });

  it("the digest carries the same pace line as the page", () => {
    const p = pace({ goal: 15_000, monthToDate: 4_000, elapsedDays: 10, daysInMonth: 30 });
    const input: DigestInput = {
      appName: "OpenMargin",
      currency: "USD",
      day: "2026-12-10",
      summary: {
        netRevenue: 1000,
        cogs: 300,
        shippingCost: 50,
        paymentFees: 30,
        adSpend: 200,
        fixedCosts: 20,
        netProfit: 400,
        orders: 10,
        mer: 5,
        breakEvenRoas: 1.6,
      },
      avg7NetProfit: null,
      alerts: [],
      goalLine: paceLine(p, (n) => `$${n.toFixed(2)}`),
    };
    const text = buildDigest(input);
    const goal = text.slice(text.indexOf("Goal:")).replace(/\n/g, " ");
    expect(goal).toBe(`Goal: ${paceLine(p, (n) => `$${n.toFixed(2)}`)}`);
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(60);
    expect(buildDigest({ ...input, goalLine: null })).not.toContain("Goal:");
  });
});

const base = (): SetupInput => ({
  now: new Date("2026-12-04T10:00:00Z"),
  skipped: [],
  store: { name: "Coffee", currency: "USD", timezone: "America/New_York", confirmed: true },
  shopify: {
    connected: true,
    shop: "coffee.myshopify.com",
    currency: "USD",
    timezone: "America/New_York",
    missingScopes: [],
    historyLimited: false,
    lastRun: { status: "success", message: null, at: new Date("2026-12-04T09:00:00Z"), records: 120 },
    orders: 120,
    firstOrderDay: "2026-10-01",
  },
  costs: {
    variantsSold: 10,
    uncostedSold: 0,
    examples: [],
    defaultCogsPercent: 30,
    reconcile: { day: "2026-12-03", ours: 1000, shopify: 1000, difference: 0, orders: 8 },
    currency: "USD",
    gatewaysWithoutFee: [],
    methodsWithoutRate: [],
  },
  meta: { connected: true, account: "act_1", lastRun: { status: "success", message: null, at: new Date("2026-12-04T09:00:00Z"), records: 40 }, warning: null },
  pixel: { installed: true, lastEventAt: new Date("2026-12-04T08:00:00Z"), origins: 1 },
  digest: { enabled: true, channels: 1, lastError: null, goal: 10_000 },
});

const check = (r: ReturnType<typeof evaluateSetup>, id: string) => r.steps.flatMap((s) => s.checks).find((c) => c.id === id)!;

describe("guided setup checks", () => {
  it("a fully set up store scores 100 with nothing left", () => {
    const r = evaluateSetup(base());
    expect(r.score).toBe(100);
    expect(r.next).toBeNull();
    expect(r.minutesLeft).toBe(0);
    expect(r.steps.map((s) => s.status)).toEqual(["done", "done", "done", "done", "done", "done"]);
    // The whole flow fits in a quarter of an hour.
    expect(
      evaluateSetup({ ...base(), shopify: { ...base().shopify, connected: false, orders: 0, lastRun: null } }).steps.reduce((n, s) => n + s.minutes, 0),
    ).toBeLessThan(15);
  });

  it("names a missing scope, from the stored warning or the live check", () => {
    expect(scopesFromWarning("The app is missing these Admin API scopes: read_customers, read_inventory. Add them…")).toEqual([
      "read_customers",
      "read_inventory",
    ]);
    const r = evaluateSetup({ ...base(), shopify: { ...base().shopify, missingScopes: ["read_customers"] } });
    expect(check(r, "shopify-scopes")).toMatchObject({ status: "fail", detail: "Missing: read_customers." });
    expect(r.steps[1]!.status).toBe("attention");
    expect(r.next).toBe("shopify");
  });

  it("read_all_orders missing is a warning, not a stop", () => {
    const r = evaluateSetup({ ...base(), shopify: { ...base().shopify, historyLimited: true } });
    expect(check(r, "shopify-history").status).toBe("warn");
    expect(r.steps[1]!.status).toBe("done");
  });

  it("a live check that Shopify refuses fails the credentials", () => {
    const r = evaluateSetup({ ...base(), shopify: { ...base().shopify, live: { ok: false, error: "Shopify API error 401: Invalid API key" } } });
    expect(check(r, "shopify-token").status).toBe("fail");
    expect(check(r, "shopify-token").detail).toContain("401");
  });

  it("40 % of variants without a cost cannot be green", () => {
    const r = evaluateSetup({ ...base(), costs: { ...base().costs, variantsSold: 10, uncostedSold: 4, examples: ["Filters"] } });
    expect(check(r, "costs-cogs").status).toBe("fail");
    expect(r.steps.find((s) => s.id === "costs")!.status).toBe("attention");
    const one = evaluateSetup({ ...base(), costs: { ...base().costs, variantsSold: 10, uncostedSold: 1 } });
    expect(check(one, "costs-cogs").status).toBe("warn");
  });

  it("shows the difference against Shopify's totals, zero when they agree", () => {
    expect(check(evaluateSetup(base()), "costs-reconcile").status).toBe("pass");
    const r = evaluateSetup({ ...base(), costs: { ...base().costs, reconcile: { day: "2026-12-03", ours: 1000, shopify: 1003, difference: 3, orders: 8 } } });
    expect(check(r, "costs-reconcile")).toMatchObject({ status: "warn" });
    expect(check(r, "costs-reconcile").detail).toContain("$3.00");
  });

  it("lists the shipping methods and gateways seen in orders without a cost", () => {
    const r = evaluateSetup({ ...base(), costs: { ...base().costs, methodsWithoutRate: ["Express"], gatewaysWithoutFee: ["paypal"] } });
    expect(check(r, "costs-fees").detail).toContain('shipping "Express", gateway "paypal"');
  });

  it("skipped optional steps leave the score; required ones cannot be skipped away", () => {
    const fresh = {
      ...base(),
      meta: { connected: false, account: null, lastRun: null, warning: null },
      pixel: { installed: false, lastEventAt: null, origins: 0 },
    };
    const before = evaluateSetup(fresh);
    expect(before.score).toBeLessThan(100);
    const after = evaluateSetup({ ...fresh, skipped: ["meta", "pixel", "shopify"] });
    expect(after.score).toBe(100);
    expect(after.steps.find((s) => s.id === "shopify")!.status).toBe("done");
    expect(after.steps.find((s) => s.id === "meta")!.status).toBe("skipped");
  });

  it("a stale pixel is a warning with what to do", () => {
    const r = evaluateSetup({ ...base(), pixel: { installed: true, lastEventAt: new Date("2026-11-20T00:00:00Z"), origins: 1 } });
    expect(check(r, "pixel-events")).toMatchObject({ status: "warn" });
    expect(check(r, "pixel-events").fix).toBeTruthy();
  });
});
