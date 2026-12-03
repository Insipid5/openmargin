import { expect, test } from "@playwright/test";

const money = (s: string) => Number(s.replace(/[^0-9.,−-]/g, "").replace(/,/g, "").replace("−", "-"));

test("Orders show net revenue after refunds (like the Overview), with gross and refunds beside it", async ({ page }) => {
  // Two weeks well in the past: refunds arrive days after the order, so these orders have had time to get them.
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
  await page.goto(`/orders?from=${day(60)}&to=${day(50)}`);
  const table = page.getByRole("table", { name: "Orders" });
  const headers = (await table.locator("thead th").allTextContents()).map((h) => h.trim());
  const col = (name: string) => headers.findIndex((h) => h.startsWith(name));
  expect(col("Net revenue")).toBeGreaterThan(0);
  expect(col("Gross revenue")).toBeGreaterThan(col("Net revenue"));
  expect(col("Refunds")).toBeGreaterThan(0);
  expect(headers).not.toContain("Revenue");

  const rows = await table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => Array.from(tr.children).map((c) => (c as HTMLElement).innerText.trim())));
  expect(rows.length).toBeGreaterThan(10);
  let refunded = 0;
  for (const r of rows) {
    const net = money(r[col("Net revenue")]!);
    const gross = money(r[col("Gross revenue")]!);
    const ref = money(r[col("Refunds")]!);
    expect(Math.abs(gross - Math.abs(ref) - net), r.join(" | ")).toBeLessThan(0.011);
    if (Math.abs(ref) > 0) refunded += 1;
  }
  // The demo store refunds some orders: at least one must show net below gross.
  expect(refunded).toBeGreaterThan(0);
});
