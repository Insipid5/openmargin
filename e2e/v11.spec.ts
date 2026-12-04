import { expect, test } from "@playwright/test";

/** v1.1 features in the public, read-only demo: every page shows generated data and nothing can be sent or changed. */

test("digest shows a preview with alerts and never sends in the demo", async ({ page }) => {
  await page.goto("/digest");
  const preview = page.getByTestId("digest-preview");
  await expect(preview).toContainText("OpenMargin daily receipt");
  await expect(preview).toContainText("Net profit");
  await expect(preview).toContainText("vs 7-day average");
  await expect(preview).toContainText("Paper Filters (100)");
  const channels = page.getByRole("table", { name: "Notification channels" });
  await expect(channels).toContainText("Slack");
  await expect(channels).toContainText("Telegram");
  for (const b of await channels.getByRole("button", { name: "Send test" }).all()) await expect(b).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save digest and alerts" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add channel" })).toBeDisabled();
});

test("data health lists reconcile differences that link to order receipts", async ({ page }) => {
  await page.goto("/data-health?range=30");
  await expect(page.getByText("Paper Filters (100)")).toBeVisible();
  const reconcile = page.getByRole("table", { name: "Days that do not reconcile" });
  await expect(reconcile).toContainText("$3.00");
  await reconcile.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: /^Order #\d+$/ })).toBeVisible();
  const receipt = page.getByRole("table", { name: "Order receipt" });
  await expect(receipt).toContainText("Net revenue");
  await expect(receipt).toContainText("Contribution before ads");
  await expect(page.getByText("Not revenue (tips, duties, gift cards)")).toBeVisible();
});

test("orders table links each order to its receipt", async ({ page }) => {
  await page.goto("/orders?range=7");
  const table = page.getByRole("table", { name: "Orders" });
  await table.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/orders\/\d+$/);
  await expect(page.getByRole("table", { name: "Order receipt" })).toContainText("Payment fee");
});

test("products show break-even ROAS and max CPA", async ({ page }) => {
  await page.goto("/products?range=30");
  const table = page.getByRole("table", { name: "Profit by product" });
  await expect(table.getByRole("columnheader", { name: "Break-even ROAS" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Max CPA" })).toBeVisible();
  await expect(table.getByRole("row", { name: /Conical Burr Grinder/ })).toContainText(/\d\.\d\d×/);
});

test("ads can be filtered by channel, including manual spend", async ({ page }) => {
  await page.goto("/ads?range=30");
  const table = page.getByRole("table", { name: "Ad performance" });
  // Google days come from the Google Ads Script and TikTok days from report files: campaigns, not one row per channel.
  await expect(table).toContainText("Search - Brand");
  await expect(table).toContainText("Prospecting | Broad | Creators");
  await page.getByRole("navigation", { name: "Channel" }).getByRole("link", { name: "TikTok Ads" }).click();
  await expect(page).toHaveURL(/channel=tiktok/);
  await expect(table).toContainText("Spark - Morning ritual");
  await expect(table).not.toContainText("Prospecting | Broad | Creators");
});

test("why profit changed: the bridge adds up and the demo shows a labelled example summary", async ({ page, request }) => {
  await page.goto("/profit-change?range=30");
  await expect(page.getByRole("table", { name: "Profit bridge" })).toContainText("Revenue per order");
  const api = await (await request.get("/api/v1/profit-change?range=30")).json();
  const sum = api.bridge.steps.reduce((n: number, s: { cents: number }) => n + s.cents, 0);
  expect(sum).toBe(api.bridge.change.cents);
  await page.getByRole("button", { name: "Explain in plain language" }).click();
  await expect(page.getByTestId("llm-summary")).toContainText("Example summary (demo): no model was called.");
  await expect(page.getByRole("button", { name: "Save provider" })).toBeDisabled();
});

test("COGS ledger shows dated cost changes and exports CSV", async ({ page, request }) => {
  await page.goto("/cogs");
  const ledger = page.getByRole("table", { name: "COGS ledger" });
  await expect(ledger.getByRole("row", { name: /Conical Burr Grinder \(Steel\)/ })).toContainText("$47.50");
  await expect(ledger.getByRole("row", { name: /Conical Burr Grinder \(Steel\)/ })).toContainText("$52.00");
  await expect(page.getByRole("button", { name: "Add cost" })).toBeDisabled();
  const csv = await request.get("/api/export/cogs");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\n")[0]).toBe("variant_id,sku,product,variant,effective_from,unit_cost");
});

test("other ad spend lists demo Google and TikTok spend, read-only", async ({ page }) => {
  await page.goto("/ad-spend");
  const table = page.getByRole("table", { name: "Manual ad spend" });
  await expect(table).toContainText("Google Ads");
  await expect(table).toContainText("TikTok Ads");
  await expect(page.getByRole("button", { name: "Save spend" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Import spend" })).toBeDisabled();
});

test("the demo API and MCP server answer without a token", async ({ request }) => {
  const summary = await request.get("/api/v1/summary?range=7");
  expect(summary.status()).toBe(200);
  expect(summary.headers()["cache-control"]).toBe("no-store");
  const s = await summary.json();
  expect(s.current.adSpend).toBeGreaterThan(s.current.metaSpend);
  const init = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } } });
  expect((await init.json()).result.serverInfo.name).toBe("openmargin");
  const note = await request.post("/api/mcp", { data: { jsonrpc: "2.0", method: "notifications/initialized" } });
  expect(note.status()).toBe(202);
  expect((await request.get("/api/mcp")).status()).toBe(405);
  const cross = await request.post("/api/mcp", { headers: { Origin: "https://evil.example" }, data: { jsonrpc: "2.0", id: 1, method: "ping" } });
  expect(cross.status()).toBe(403);
  const products = await request.get("/api/v1/products?range=30");
  const p = (await products.json()).products[0];
  expect(p).toHaveProperty("breakEvenRoas");
  expect(p).toHaveProperty("maxCpa");
});

test("API & MCP settings list tokens but cannot create one in the demo", async ({ page }) => {
  await page.goto("/settings/api");
  await expect(page.getByRole("table", { name: "API tokens" })).toContainText("Google Sheets (demo)");
  await expect(page.getByRole("button", { name: "Create read-only token" })).toBeDisabled();
  await expect(page.getByRole("table", { name: "API endpoints" })).toContainText("POST /api/mcp");
});

test("installable: web manifest and icons", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const m = await res.json();
  expect(m.display).toBe("standalone");
  for (const icon of m.icons) expect((await request.get(icon.src)).headers()["content-type"]).toBe("image/png");
});
