import { expect, test } from "@playwright/test";

test("date range presets update the overview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "7d" }).click();
  await expect(page).toHaveURL(/range=7/);
  await expect(page.getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("vs previous 7 days")).toBeVisible();
});

test("custom date range", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Custom" }).click();
  const to = await page.getByLabel("To", { exact: true }).inputValue();
  const from = new Date(new Date(`${to}T00:00:00Z`).getTime() - 13 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("From", { exact: true }).fill(from);
  await page.getByRole("button", { name: "Apply range" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${from}`));
  await expect(page.getByText("vs previous 14 days")).toBeVisible();
});

test("ads drill down from campaign to ad set to ad", async ({ page }) => {
  await page.goto("/ads?range=30");
  const table = page.getByRole("table", { name: "Ad performance" });
  await table.getByRole("link", { name: "Prospecting | Broad | Creators" }).click();
  await expect(page).toHaveURL(/level=adset/);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Prospecting | Broad | Creators");
  await table.getByRole("link", { name: "Broad US 25–54" }).click();
  await expect(page).toHaveURL(/level=ad&/);
  await expect(table).toContainText("Creator: Maya unboxing");
});

test("table sorting and product variants", async ({ page }) => {
  await page.goto("/products");
  const table = page.getByRole("table", { name: "Profit by product" });
  await table.getByRole("button", { name: "Refund rate" }).click();
  await expect(table.getByRole("columnheader", { name: "Refund rate" })).toHaveAttribute("aria-sort", "descending");
  await table.getByRole("button", { name: "Show variants of Cold Brew Kit" }).click();
  await expect(table).toContainText("Glacier White");
});

test("demo mode is read-only", async ({ page, request }) => {
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
  await expect(page.getByText("read-only demo")).toBeVisible();
  const cron = await request.post("/api/cron/sync");
  expect([401, 503]).toContain(cron.status());
});

test("daily P&L exports as CSV", async ({ request }) => {
  const res = await request.get("/api/export/daily?range=7");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  const lines = (await res.text()).trim().split("\n");
  expect(lines[0]).toContain("Net profit");
  expect(lines).toHaveLength(8);
});

test("mobile layout has a working menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Customers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();
});

test("no page scrolls sideways at 390 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/ads", "/ads?level=ad", "/products", "/customers", "/connections", "/settings", "/sync", "/setup", "/today", "/import", "/orders", "/orders/6101001", "/data-health", "/profit-change", "/digest", "/cogs", "/ad-spend", "/settings/api"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll, `${path} is ${scroll}px wide`).toBeLessThanOrEqual(client);
  }
});
