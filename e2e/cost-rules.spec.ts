import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { parseCsvRows } from "../src/lib/csv";
import { signIn } from "./helpers";

/**
 * Cost rules and the monthly P&L: the demo (read-only, rules seeded) in every theme, mode and at
 * 390 px, the "test this rule" preview, rule names on receipts, Data health, the accounting files;
 * then the writing forms on the password-protected install, including importing the same CSVs twice.
 */

const SHOTS = path.join(process.env.SHOTS_DIR ?? "screenshots", "cost-rules");
mkdirSync(SHOTS, { recursive: true });

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function useTheme(page: Page, theme: string, mode: string) {
  const base = test.info().project.use.baseURL!;
  await page.context().addCookies([
    { name: "openmargin-theme", value: theme, url: base },
    { name: "openmargin-mode", value: mode, url: base },
  ]);
  await page.addInitScript(() => sessionStorage.setItem("openmargin-printed", "1"));
}

for (const theme of ["till", "halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`${theme} ${mode}: cost rules, monthly P&L and a rule-costed receipt render, also at 390 px`, async ({ page }) => {
      test.setTimeout(120_000);
      await useTheme(page, theme, mode);
      await page.emulateMedia({ colorScheme: mode });
      const errors = trackErrors(page);
      for (const [p, heading] of [
        ["/costs", "Cost rules"],
        ["/pnl", "Monthly P&L"],
        ["/orders/6101001", "Order #1001"],
      ] as const) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(p, { waitUntil: "networkidle" });
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const name = p.replace(/\W+/g, "-").replace(/^-|-$/g, "");
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}.png`), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(200);
        const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(scroll, `${p} is ${scroll}px wide at 390`).toBeLessThanOrEqual(client);
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}-390.png`), fullPage: true });
      }
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }
}

test("the receipt names the rule behind each cost line", async ({ page }) => {
  await page.goto("/orders/6101001");
  const receipt = page.getByRole("table", { name: "Order receipt" });
  await expect(receipt).toContainText(/USPS Ground 0–1 kg.*rule #\d+/);
  await expect(receipt).toContainText(/Mailer box \+ filler.*rule #\d+/);
  await expect(receipt).toContainText(/3PL pick fee: 1 item × 0\.45/);
  await expect(receipt).toContainText(/Shopify Payments \(Basic, US\).*rule #\d+/);
});

test("test a rule on the demo: preview of the last 30 days without saving", async ({ page }) => {
  await page.goto("/costs");
  await expect(page.getByRole("button", { name: "Save rule" })).toBeDisabled();
  const form = page.locator('[data-cost-rule-form="rule-new"]');
  await form.getByLabel("Name on receipts").fill("Australia Post");
  await form.getByLabel("Ship-to countries").fill("AU");
  await form.getByLabel("Fixed (USD)").fill("24.50");
  await form.getByRole("button", { name: "Test this rule" }).click();
  const preview = form.locator("[data-rule-preview]");
  await expect(preview).toContainText(/this rule decides \d+ of \d+ orders/);
  await expect(preview.getByRole("table", { name: "Orders this rule matches" })).toContainText("rule #");
  // Australia had no rule: its orders are listed as unmatched on Data health.
  await page.goto("/data-health");
  await expect(page.locator("[data-cost-rule-health]")).toContainText(/matched no rule/);
  await expect(page.locator("[data-cost-rule-health]")).toContainText("AU");
});

test("monthly P&L downloads as a plain table and as balanced QuickBooks and Xero journals", async ({ request }) => {
  const month = await (async () => {
    const res = await request.get("/api/export/pnl?format=plain");
    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(text.split("\n")[0]).toBe("Month,Section,Line,Amount,Currency");
    expect(text).toContain("Net profit");
    expect(text).toContain("Meta ads agency (5% of Meta spend)");
    return text.split("\n")[1]!.split(",")[0]!;
  })();
  const q = await request.get(`/api/export/pnl?month=${month}&format=quickbooks`);
  const qRows = parseCsvRows(await q.text());
  expect(qRows[0]).toEqual(["Journal No", "Journal Date", "Account Name", "Debits", "Credits", "Description", "Name", "Currency Code"]);
  const cents = (v: string | undefined) => Math.round(Number(v || 0) * 100);
  expect(qRows.slice(1).reduce((n, r) => n + cents(r[3]), 0)).toBe(qRows.slice(1).reduce((n, r) => n + cents(r[4]), 0));
  const x = await request.get(`/api/export/pnl?month=${month}&format=xero`);
  const xRows = parseCsvRows(await x.text()).slice(1);
  expect(xRows.length).toBeGreaterThan(5);
  expect(xRows.reduce((n, r) => n + cents(r[5]), 0)).toBe(0);
  expect((await request.get("/api/export/pnl?month=2026-13")).status()).toBe(400);
});

test.describe("on a password-protected install", () => {
  test.use({ baseURL: AUTH_BASE_URL });

  test("save, test and delete a rule; importing the same CSVs twice changes nothing", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await page.goto("/costs");
    const shippingRows = page.locator('[data-rule-kind="shipping"] tbody tr');
    const imported = page.locator('[data-rule-kind="shipping"] tbody tr', { hasText: "E2E Post AU" });
    const others = (await shippingRows.count()) - (await imported.count());

    const rates = "name,countries,methods,min_kg,max_kg,fixed,per_kg\nE2E Post AU,AU,DHL,0,2,21.40,0\nE2E Post AU,AU,DHL,2,10,21.40,3.10\n";
    for (let i = 0; i < 2; i++) {
      await page.locator("#rates-csv-text").fill(rates);
      await page.getByRole("button", { name: "Import rates" }).click();
      await expect(page.getByText(/Imported 2 shipping rates/)).toBeVisible();
      await page.reload();
      await expect(imported).toHaveCount(2);
      await expect(shippingRows).toHaveCount(others + 2);
    }
    // The export reads back in the same format.
    const exported = await page.request.get("/api/export/cost-rules");
    expect(await exported.text()).toContain("E2E Post AU");

    // Per-order shipping costs: twice the same file, the order's cost stays the same.
    for (let i = 0; i < 2; i++) {
      await page.locator("#ship-csv-text").fill("order,shipping_cost\n#1001,7.40\n#999999,3\n");
      await page.getByRole("button", { name: "Import shipping costs" }).click();
      await expect(page.getByText(/Set the shipping cost of 1 order/)).toBeVisible();
      await page.reload();
    }
    await expect(page.locator("[data-cost-health]")).toContainText(/1 orders use an imported shipping cost \(\$7\.40 in all\)/);
    await page.goto("/orders/6101001");
    await expect(page.getByRole("table", { name: "Order receipt" })).toContainText("From your shipping cost import: 7.40");

    // A new rule: tested, saved, shown, deleted.
    await page.goto("/costs");
    const form = page.locator('[data-cost-rule-form="rule-new"]');
    await form.getByLabel("Cost", { exact: true }).selectOption("channel");
    await form.getByLabel("Name on receipts").fill("E2E Amazon fee");
    await form.getByLabel("Sales channels").fill("Amazon");
    await form.getByLabel("Percent").fill("15");
    await form.getByRole("button", { name: "Test this rule" }).click();
    await expect(form.locator("[data-rule-preview]")).toContainText("decides 0 of");
    await form.getByRole("button", { name: "Save rule" }).click();
    await expect(page.getByText('Saved "E2E Amazon fee"')).toBeVisible();
    await page.reload();
    const row = page.locator('[data-rule-kind="channel"] tr', { hasText: "E2E Amazon fee" });
    await expect(row).toContainText("15%");
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Delete" }).click();
    await page.reload();
    await expect(page.locator('[data-rule-kind="channel"] tr', { hasText: "E2E Amazon fee" })).toHaveCount(0);

    // An expense.
    const exp = page.locator("[data-expenses]");
    await exp.getByLabel("Name").first().fill("E2E accountant");
    await exp.getByLabel(/Amount/).first().fill("150");
    await exp.getByRole("button", { name: "Add expense" }).click();
    await expect(page.getByText('Saved "E2E accountant"')).toBeVisible();

    // Clean up the per-order costs so other tests see the seeded numbers.
    await page.reload();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Remove imported costs" }).click();
    await expect(page.getByRole("button", { name: "Remove imported costs" })).toHaveCount(0);
    await page.reload();
    await expect(page.locator("[data-cost-health]")).not.toContainText("imported shipping cost");
  });
});
