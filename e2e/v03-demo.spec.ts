import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * The demo holds two stores: the coffee store (USD) and a small tea store (EUR, VAT
 * included). The sidebar switches between them, the Overview can show both combined
 * in USD at a typed-in rate, and the API and MCP take a store.
 */

const SHOTS = path.join(process.env.SHOTS_DIR ?? "screenshots", "v03");
mkdirSync(SHOTS, { recursive: true });

const switcher = (page: Page) => page.getByTestId("store-switcher").filter({ visible: true });

test("the store switcher changes every page to the other store", async ({ page }) => {
  await page.goto("/products?range=90");
  await expect(page.locator("main")).toContainText("Cold Brew Kit");
  await switcher(page).locator("summary").click();
  await switcher(page).getByRole("button", { name: /Fjord & Leaf Tea/ }).click();
  await expect(page).toHaveURL(/\/products\?range=90$/);
  await expect(page.locator("main")).toContainText("Kyoto Sencha");
  await expect(page.locator("main")).not.toContainText("Cold Brew Kit");
  await expect(switcher(page).locator("summary")).toContainText("Fjord & Leaf Tea");
  await expect(switcher(page).locator("summary")).toContainText("EUR");
  // Money on the tea store's pages is in euros.
  await page.goto("/");
  await expect(page.locator("main")).toContainText("€");
  // An order of the other store is not found from here.
  expect((await page.request.get("/orders/6101001")).status()).toBe(404);
  // Back to the coffee store.
  await switcher(page).locator("summary").click();
  await switcher(page).getByRole("button", { name: /Northbound Coffee Gear/ }).click();
  await expect(page.locator("main")).toContainText("$");
});

test("All stores combines both stores in USD and says how", async ({ page }) => {
  await page.goto("/");
  await switcher(page).locator("summary").click();
  await switcher(page).getByRole("link", { name: "All stores, combined" }).click();
  await expect(page).toHaveURL(/\/\?view=all$/);
  // Fixed days, so the API calls below cover exactly the same days in both stores.
  const days = "from=2026-11-01&to=2026-11-30";
  await page.goto(`/?view=all&${days}`);
  await expect(page.getByRole("heading", { level: 1, name: "All stores" })).toBeVisible();
  const note = page.getByTestId("fx-note");
  await expect(note).toContainText("Converted to USD.");
  await expect(note).toContainText("1 EUR = 1.08 USD (typed in on");
  const table = page.getByRole("table", { name: "Stores compared" });
  await expect(table).toContainText("Northbound Coffee Gear");
  await expect(table).toContainText("Fjord & Leaf Tea");
  await expect(table).toContainText("€");
  // The combined net revenue is the coffee store's plus the tea store's at 1.08.
  const coffee = await (await page.request.get(`/api/v1/summary?${days}&store=1`)).json();
  const tea = await (await page.request.get(`/api/v1/summary?${days}&store=2`)).json();
  expect(coffee.currency).toBe("USD");
  expect(tea.currency).toBe("EUR");
  const combined = Math.round(coffee.current.netRevenue + tea.current.netRevenue * 1.08);
  await expect(page.locator("main")).toContainText(combined.toLocaleString("en-US"));
});

test("the stores page lists both stores and the rate, read-only in the demo", async ({ page }) => {
  await page.goto("/stores");
  await expect(page.getByRole("heading", { level: 1, name: "Stores & currency" })).toBeVisible();
  await expect(page.getByLabel("Value of 1 EUR in USD")).toHaveValue("1.08");
  await expect(page.getByRole("button", { name: "Add store" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save currency and rates" })).toBeDisabled();
});

test("the API and MCP of the demo take a store", async ({ request }) => {
  const stores = await (await request.get("/api/v1/stores")).json();
  expect(stores.stores.map((s: { name: string; currency: string }) => `${s.name} ${s.currency}`)).toEqual(["Northbound Coffee Gear USD", "Fjord & Leaf Tea EUR"]);
  const res = await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_products", arguments: { range: "90", store: 2, limit: 3 } } },
  });
  const result = (await res.json()).result;
  expect(result.structuredContent.currency).toBe("EUR");
  expect(JSON.stringify(result.structuredContent.products)).not.toContain("Cold Brew Kit");
  expect((await request.get("/api/v1/summary?store=99")).status()).toBe(403);
});

/** Screenshots of the switcher and the combined view in every theme and mode, wide and at 390 px. */
for (const theme of ["till", "halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`switcher and All stores look right in ${theme} ${mode}`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ colorScheme: mode, baseURL });
      await context.addCookies([
        { name: "openmargin-theme", value: theme, url: baseURL! },
        { name: "openmargin-mode", value: mode, url: baseURL! },
      ]);
      await context.addInitScript(() => sessionStorage.setItem("openmargin-printed", "1"));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => (m.type() === "error" ? errors.push(m.text()) : undefined));

      await page.goto("/?view=all", { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { level: 1, name: "All stores" })).toBeVisible();
      await switcher(page).locator("summary").click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-all-stores.png`), fullPage: true });
      await page.goto("/stores", { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-stores.png`), fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/?view=all", { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-all-stores-390.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Open menu" }).click();
      await switcher(page).locator("summary").click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-switcher-390.png`) });
      await page.goto("/stores", { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-stores-390.png`), fullPage: true });
      // Nothing may scroll sideways at 390 px except tables inside their own scroll box.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(errors, errors.join("\n")).toEqual([]);
      await context.close();
    });
  }
}
