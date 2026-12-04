import { expect, test, type Page } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn as signInOwner } from "./helpers";

/**
 * v1.1 features on a password-protected install (not the read-only demo): API tokens
 * end to end, MCP over HTTP with a token, the Sheets CSV link, and the forms that
 * write data (manual ad spend, COGS ledger, channels).
 */
test.use({ baseURL: AUTH_BASE_URL });

async function signIn(page: Page) {
  await signInOwner(page);
}

test("an API token reads the API, MCP and the Sheets CSV link, and stops working when revoked", async ({ page, playwright }) => {
  await signIn(page);
  await page.goto("/settings/api");
  await page.getByLabel("Token name").fill("e2e script");
  await page.getByRole("button", { name: "Create read-only token" }).click();
  const tokenField = page.getByLabel("Your new token");
  await expect(tokenField).toBeVisible();
  const token = await tokenField.inputValue();
  expect(token).toMatch(/^om_/);
  await expect(page.getByTestId("new-token")).toContainText(`/api/v1/daily.csv?range=30&token=${token}`);

  // A fresh client with no cookies: only the token counts.
  const api = await playwright.request.newContext({ baseURL: AUTH_BASE_URL });
  const auth = { Authorization: `Bearer ${token}` };
  const summary = await api.get("/api/v1/summary?range=30", { headers: auth });
  expect(summary.status()).toBe(200);
  const body = await summary.json();
  expect(body.currency).toBe("USD");
  expect(typeof body.current.netProfit).toBe("number");
  for (const path of ["/api/v1/daily?range=7", "/api/v1/products?range=30", "/api/v1/campaigns?range=30&channel=google", "/api/v1/cohorts", "/api/v1/profit-change?range=30", "/api/v1/cost-rules", "/api/v1/pnl", "/api/v1/pnl?format=xero"]) {
    expect((await api.get(path, { headers: auth })).status(), path).toBe(200);
  }
  expect((await api.get("/api/v1/summary?range=8", { headers: auth })).status()).toBe(400);

  const csv = await api.get(`/api/v1/daily.csv?range=7&token=${token}`);
  expect(csv.status()).toBe(200);
  expect((await csv.text()).split("\n")[0]).toContain("Net profit");

  const list = await api.post("/api/mcp", { headers: auth, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  const names = (await list.json()).result.tools.map((t: { name: string }) => t.name);
  expect(names).toEqual(["list_stores", "get_profit_summary", "get_daily_pnl", "get_products", "get_campaigns", "explain_profit_change", "get_attribution", "get_order_journey", "get_cost_rules", "get_monthly_pnl", "get_today", "get_setup_status"]);
  const call = await api.post("/api/mcp", {
    headers: auth,
    data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "explain_profit_change", arguments: { range: "30" } } },
  });
  const result = (await call.json()).result;
  expect(result.isError).toBe(false);
  const steps = result.structuredContent.bridge.steps as { cents: number }[];
  expect(steps.reduce((n, s) => n + s.cents, 0)).toBe(result.structuredContent.bridge.change.cents);

  // A token cannot change anything: server actions need the browser session.
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("row", { name: /e2e script/ }).getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("row", { name: /e2e script/ })).toContainText("Revoked");
  expect((await api.get("/api/v1/summary?range=30", { headers: auth })).status()).toBe(401);
  expect((await api.get(`/api/v1/daily.csv?range=7&token=${token}`)).status()).toBe(401);
  await api.dispose();
});

test("manual ad spend counts in the Ads page under its own channel", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await signIn(page);
  await page.goto("/ad-spend");
  const csv = "date,channel,spend,conversions,conversion_value\n2026-01-05,pinterest,321.45,3,410\n2026-01-05,nonsense,1,,\n";
  await page.getByLabel("Or paste CSV").fill(csv);
  await page.getByRole("button", { name: "Import spend" }).click();
  await expect(page.getByText(/Imported 1 day of spend\. 1 line skipped/)).toBeVisible();
  await page.goto("/ads?from=2026-01-05&to=2026-01-05&channel=pinterest");
  await expect(page.getByRole("table", { name: "Ad performance" })).toContainText("Pinterest Ads (manual)");
  await expect(page.getByRole("table", { name: "Ad performance" })).toContainText("$321");
});

test("a dated cost changes product COGS from its date on, and the CSV export includes it", async ({ page }) => {
  await signIn(page);
  await page.goto("/cogs");
  await page.getByLabel("Variant").selectOption({ label: "Paper Filters (100) · FLT-100" });
  await page.getByLabel("Effective from").fill("2020-01-01");
  await page.getByLabel(/Unit cost/).fill("1.25");
  await page.getByRole("button", { name: "Add cost" }).click();
  await expect(page.getByText("Saved. Orders from 2020-01-01 use the new cost.")).toBeVisible();
  const res = await page.request.get("/api/export/cogs");
  expect(res.status()).toBe(200);
  expect(await res.text()).toMatch(/FLT-100,Paper Filters \(100\),,2020-01-01,1\.25/);
  // The variant no longer shows up as missing a cost.
  await page.goto("/data-health");
  await expect(page.getByText("Every variant has a cost.")).toBeVisible();
});

test("adding a channel validates the webhook host and stores only a masked destination", async ({ page }) => {
  await signIn(page);
  await page.goto("/digest");
  await expect(page.getByTestId("digest-preview")).toContainText("daily receipt");
  await page.getByLabel("Channel", { exact: true }).selectOption("slack");
  await page.getByLabel("Webhook URL").fill("https://hooks.slack.com.attacker.example/services/x");
  await page.getByRole("button", { name: "Add channel" }).click();
  await expect(page.getByText("The URL must be on hooks.slack.com.")).toBeVisible();
  await page.getByLabel("Webhook URL").fill("https://hooks.slack.com/services/TE2E/BE2E/e2eSecretPartXyZ9");
  await page.getByRole("button", { name: "Add channel" }).click();
  await expect(page.getByText("Channel added.")).toBeVisible();
  await page.reload();
  const table = page.getByRole("table", { name: "Notification channels" });
  await expect(table).toContainText("hooks.slack.com/…/XyZ9");
  expect(await page.content()).not.toContain("e2eSecretPart");
});
