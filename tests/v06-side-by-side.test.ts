import { describe, expect, it } from "vitest";
import { autoMapColumns, compareDays, parseTheirFile, type OurDay } from "@/lib/side-by-side/compare";

const day = (date: string, x: Partial<OurDay> = {}): OurDay => ({
  date,
  orders: 10,
  grossSales: 1000,
  discounts: 50,
  refunds: 0,
  netSales: 950,
  shippingRevenue: 40,
  taxes: 80,
  netRevenue: 990,
  totalSales: 1070,
  cogs: 300,
  shippingCost: 60,
  paymentFees: 30,
  adSpend: 200,
  netProfit: 400,
  ...x,
});

const days = (n: number, f: (i: number) => Partial<OurDay> = () => ({})) =>
  Array.from({ length: n }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, "0")}`, f(i)));

const ctx = { timezone: "America/New_York", channels: ["Meta"] };

describe("side-by-side: reading their file", () => {
  it("recognises Shopify's sales report and reads returns and discounts as positive", () => {
    const csv = ["Day,Orders,Gross sales,Discounts,Returns,Net sales,Shipping charges,Taxes,Total sales", "2026-11-01,10,1000.00,-50.00,-20.00,930.00,40.00,80.00,1050.00", "Total,10,1000,-50,-20,930,40,80,1050"].join("\n");
    const p = parseTheirFile(csv);
    expect(p.map).toMatchObject({ date: "Day", orders: "Orders", discounts: "Discounts", refunds: "Returns", netSales: "Net sales", shippingRevenue: "Shipping charges", totalSales: "Total sales" });
    expect(p.days.get("2026-11-01")).toMatchObject({ discounts: 50, refunds: 20, netSales: 930 });
    expect(p.days.size).toBe(1); // the totals row is not a day
  });

  it("maps a plain 'Shipping' column to a cost outside Shopify's report", () => {
    expect(autoMapColumns(["Date", "Revenue", "Shipping", "Ad Spend", "Net Profit"])).toMatchObject({ shippingCost: "Shipping", netRevenue: "Revenue", adSpend: "Ad Spend", netProfit: "Net Profit" });
    expect(autoMapColumns(["Day", "Net sales", "Shipping", "Total sales"]).shippingRevenue).toBe("Shipping");
  });

  it("reads European number and date formats and adds up rows split by channel", () => {
    const csv = ["Datum;Ad spend;Net profit", "01.11.2026;120,50;300,00", "01.11.2026;79,50;", "02.11.2026;1.234,56;10"].join("\n");
    const p = parseTheirFile(csv, { date: "Datum" });
    expect(p.days.get("2026-11-01")!.adSpend).toBeCloseTo(200);
    expect(p.days.get("2026-11-02")!.adSpend).toBeCloseTo(1234.56);
  });

  it("lists rows it cannot read instead of guessing", () => {
    const p = parseTheirFile("Date,Net profit\nyesterday,10\n2026-11-02,abc");
    expect(p.skipped.map((s) => s.reason)).toEqual(['"yesterday" is not a date', 'Net profit: "abc" is not a number']);
  });
});

describe("side-by-side: comparing and explaining", () => {
  const theirs = (rows: Record<string, Partial<OurDay>>) => new Map(Object.entries(rows).map(([d, v]) => [d, v as Record<string, number>]));

  it("matches identical numbers on every line", () => {
    const ours = days(5);
    const c = compareDays(ours, theirs(Object.fromEntries(ours.map((d) => [d.date, { netRevenue: d.netRevenue, netProfit: d.netProfit, orders: d.orders }]))), ctx);
    expect(c.score).toBe(1);
    expect(c.metrics.every((m) => m.matched === m.days && m.hints.length === 0)).toBe(true);
  });

  it("explains revenue that includes tax", () => {
    const ours = days(7);
    const c = compareDays(ours, theirs(Object.fromEntries(ours.map((d) => [d.date, { netRevenue: d.netRevenue + d.taxes }]))), ctx);
    const m = c.metrics.find((x) => x.id === "netRevenue")!;
    expect(m.matched).toBe(0);
    expect(m.hints.join(" ")).toMatch(/includes tax/);
  });

  it("finds a time-zone shift of one day", () => {
    const ours = days(10, (i) => ({ netProfit: 100 + i * 37 }));
    // Their day N holds our day N+1.
    const rows = Object.fromEntries(ours.slice(0, -1).map((d, i) => [d.date, { netProfit: ours[i + 1]!.netProfit }]));
    const c = compareDays(ours, theirs(rows), ctx);
    expect(c.metrics[0]!.hints.join(" ")).toMatch(/shifted by one.*America\/New_York/);
  });

  it("sees refunds booked on a different day when the period total agrees", () => {
    const ours = days(6, (i) => (i === 2 ? { refunds: 100, netRevenue: 890 } : {}));
    const rows = Object.fromEntries(ours.map((d, i) => [d.date, { netRevenue: i === 1 ? 890 : i === 2 ? 990 : d.netRevenue }]));
    const m = compareDays(ours, theirs(rows), ctx).metrics[0]!;
    expect(m.totalOk).toBe(true);
    expect(m.hints.join(" ")).toMatch(/refund counted on the order's date/);
  });

  it("flags ad spend counted twice and ad spend in another currency", () => {
    const ours = days(5, (i) => ({ adSpend: 100 + i * 20 }));
    const doubled = compareDays(ours, theirs(Object.fromEntries(ours.map((d) => [d.date, { adSpend: d.adSpend * 2 }]))), ctx).metrics[0]!;
    expect(doubled.hints.join(" ")).toMatch(/twice/);
    const fx = compareDays(ours, theirs(Object.fromEntries(ours.map((d) => [d.date, { adSpend: d.adSpend * 1.0832 }]))), ctx).metrics[0]!;
    expect(fx.hints.join(" ")).toMatch(/currency difference/);
  });

  it("points at products without a cost when COGS differs", () => {
    const ours = days(3);
    const m = compareDays(ours, theirs(Object.fromEntries(ours.map((d) => [d.date, { cogs: d.cogs + 40 }]))), { ...ctx, variantsWithoutCost: 2 }).metrics[0]!;
    expect(m.hints[0]).toMatch(/2 variants sold in this period have no cost/);
  });

  it("only compares days both sides have, and counts the rest", () => {
    const c = compareDays(days(3), theirs({ "2026-11-02": { orders: 10 }, "2026-12-25": { orders: 3 } }), ctx);
    expect(c.rows.map((r) => r.date)).toEqual(["2026-11-02"]);
    expect(c.daysOutside).toBe(1);
  });

  it("counts orders exactly and money within the tolerance", () => {
    const ours = days(2);
    const c = compareDays(ours, theirs({ "2026-11-01": { orders: 11, netProfit: 403 }, "2026-11-02": { orders: 10, netProfit: 405 } }), ctx);
    expect(c.rows[0]!.cells.orders!.ok).toBe(false);
    expect(c.rows[0]!.cells.netProfit!.ok).toBe(true); // 3 of 400 is within 1%
    expect(c.rows[1]!.cells.netProfit!.ok).toBe(false); // 5 of 405 is not
  });
});
