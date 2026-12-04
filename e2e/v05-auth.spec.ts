import { expect, test } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn } from "./helpers";

/**
 * v0.5 on a password-protected install (the generated coffee store as store 1): the import goes
 * through check → import → idempotent re-import → undo, the Google Ads Script's address writes
 * spend, the goal and start page are saved, setup steps can be confirmed and skipped, and the
 * full export downloads. Dates are kept far before the demo's 180 days so other tests' totals stay.
 */
test.use({ baseURL: AUTH_BASE_URL });
test.describe.configure({ mode: "serial" });

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test("import: check, import, re-import changes nothing, undo puts it back", async ({ page }) => {
  await signIn(page);
  const d1 = day(-300);
  const d2 = day(-299);
  const csv = `Date,Platform,Campaign,Amount spent,Clicks\n${d1},Microsoft Ads,Bing Brand,"12,40",20\n${d2},Microsoft Ads,Bing Brand,13.10,22\n${d2},Microsoft Ads,Bing Brand,13.10,22\n${d2},Snapchat,Story,5,1\n`;
  const upload = async () => {
    await page.goto("/import");
    await page.getByLabel("CSV file").setInputFiles({ name: "bing.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(page.getByLabel("Import into")).toHaveValue("ad_spend");
    await expect(page.getByTestId("import-preview")).toContainText("2 rows to import, 1 rejected, 1 exact duplicate dropped");
    await page.getByTestId("import-check").click();
    await expect(page.getByTestId("import-check-result")).toBeVisible();
  };
  await upload();
  await expect(page.getByTestId("import-check-result")).toContainText("If you import: 2 new, 0 changed, 0 unchanged, 1 skipped");
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-result")).toContainText("Imported: 2 new");

  const spend = async () =>
    (await (await page.request.get(`/api/v1/campaigns?from=${d1}&to=${d2}&channel=bing`)).json()).rows as { name: string; spend: number }[];
  expect((await spend()).map((r) => [r.name, r.spend])).toEqual([["Bing Brand", 25.5]]);

  await upload();
  await expect(page.getByTestId("import-check-result")).toContainText("0 new, 0 changed, 2 unchanged");
  await expect(page.getByTestId("import-check-result")).toContainText("This file was imported the same way");
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-result")).toContainText("2 unchanged");
  expect((await spend()).map((r) => r.spend)).toEqual([25.5]);

  // Undo twice: the empty re-import, then the first one.
  await page.getByTestId("import-undo").click();
  await expect(page.getByTestId("import-result")).toContainText("Undone.");
  await expect(async () => {
    await page.goto("/import");
    await expect(page.getByRole("table", { name: "Recent imports" })).toContainText("Undone", { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Undo latest import" }).click();
  // Nothing is left to undo, so the button goes away with the page's refresh.
  await expect(page.getByRole("button", { name: "Undo latest import" })).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Recent imports" }).getByRole("row", { name: /Undone/ })).toHaveCount(2);
  expect(await spend()).toEqual([]);
});

test("expenses import into the cost rules' ledger: re-import changes nothing, undo removes them", async ({ page }) => {
  await signIn(page);
  const start = day(-320);
  const end = day(-310);
  const csv = `Title,Cost,Type,Start date,End date,Recurring\nE2E bookkeeping,240,Fixed,${start},${end},Yes\nE2E agency,7,Percent of ad spend,${start},${end},Yes\n`;
  const upload = async () => {
    await page.goto("/import");
    await page.getByLabel("CSV file").setInputFiles({ name: "expenses.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(page.getByLabel("Import into")).toHaveValue("expenses");
    await page.getByTestId("import-check").click();
    await expect(page.getByTestId("import-check-result")).toBeVisible();
  };
  const ledger = async () =>
    ((await (await page.request.get("/api/v1/cost-rules")).json()).expenses as { name: string; kind: string; amount: number; percent: number; endDate: string | null }[])
      .filter((e) => e.name.startsWith("E2E bookkeeping") || e.name.startsWith("E2E agency"))
      .map((e) => `${e.name}|${e.kind}|${e.kind === "fixed" ? e.amount : e.percent}|${e.endDate}`)
      .sort();

  await upload();
  await expect(page.getByTestId("import-check-result")).toContainText("If you import: 2 new, 0 changed, 0 unchanged");
  await expect(page.getByTestId("import-check-result")).not.toContainText("expenses ledger");
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-result")).toContainText("Imported: 2 new");
  expect(await ledger()).toEqual([`E2E agency|ad_spend_pct|7|${end}`, `E2E bookkeeping|fixed|240|${end}`]);
  await page.goto("/costs");
  await expect(page.locator("[data-expenses]")).toContainText("E2E bookkeeping");

  await upload();
  await expect(page.getByTestId("import-check-result")).toContainText("0 new, 0 changed, 2 unchanged");
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-result")).toContainText("2 unchanged");
  expect(await ledger()).toHaveLength(2);

  // Undo the empty re-import, then the first: the ledger is as before.
  const undone = () => page.getByRole("table", { name: "Recent imports" }).getByRole("row", { name: /Undone/ });
  for (let i = 0; i < 2; i++) {
    await page.goto("/import");
    const before = await undone().count();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Undo latest import" }).click();
    await expect(async () => {
      await page.goto("/import");
      expect(await undone().count()).toBe(before + 1);
    }).toPass({ timeout: 15_000 });
  }
  await expect.poll(ledger, { timeout: 15_000 }).toEqual([]);
});

test("the Google Ads Script's address writes campaign spend; days sent again replace; a new key stops the old one", async ({ page, request }) => {
  await signIn(page);
  await page.goto("/ad-spend");
  const script = (await page.getByTestId("ads-script").textContent())!;
  const url = new URL(JSON.parse(/var OPENMARGIN_URL = (".*?");/.exec(script)![1]!));
  expect(url.pathname).toBe("/api/ingest/ads");
  const d = day(-310);
  const payload = (cost: number) => ({
    v: 1,
    source: "google_ads_script",
    account: "123-456-7890",
    currency: "USD",
    rows: [{ date: d, campaignId: "77", campaign: "E2E Search", cost, clicks: 3, impressions: 90, conversions: 1, value: 50 }],
  });
  const target = `${url.pathname}${url.search}`;
  expect((await request.post(target, { data: payload(10) })).status()).toBe(200);
  expect((await request.post(target, { data: payload(10) })).status()).toBe(200);
  expect((await request.post(target, { data: payload(12.5) })).status()).toBe(200);
  const rows = (await (await page.request.get(`/api/v1/campaigns?from=${d}&to=${d}&channel=google`)).json()).rows as { name: string; spend: number }[];
  expect(rows.map((r) => [r.name, r.spend])).toEqual([["E2E Search", 12.5]]);
  expect((await request.post(target, { data: { ...payload(1), currency: "dollars" } })).status()).toBe(400);
  expect((await request.post(target, { headers: { "content-type": "application/json" }, data: "x".repeat(1_100_000) })).status()).toBe(413);

  await page.reload();
  await expect(page.getByTestId("script-status")).toContainText("Last refused push");
  page.once("dialog", (dlg) => dlg.accept());
  await page.getByRole("button", { name: "New key" }).click();
  await expect(page.getByText(/New key\. Paste the new script/)).toBeVisible();
  expect((await request.post(target, { data: payload(1) })).status()).toBe(401);
});

test("goal and start page: Today becomes the landing page, the Overview stays one click away", async ({ page }) => {
  await signIn(page);
  await page.goto("/today");
  await page.getByLabel("Monthly net profit goal (USD)").fill("30000");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("Goal saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monthly net profit goal (USD)")).toHaveValue("30000");
  await page.getByRole("button", { name: "Make Today my start page" }).click();
  await expect(page.getByText("Today is now the start page.")).toBeVisible();
  try {
    await page.goto("/");
    await expect(page).toHaveURL(/\/today$/);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  } finally {
    await page.goto("/today");
    await page.getByRole("button", { name: "Start on the Overview instead" }).click();
    await expect(page.getByText("The Overview is now the start page.")).toBeVisible();
    await page.getByLabel("Monthly net profit goal (USD)").fill("25000");
    await page.getByRole("button", { name: "Save goal" }).click();
    await expect(page.getByText("Goal saved.")).toBeVisible();
  }
});

test("setup: confirm the store, skip and restore an optional step; the full export downloads", async ({ page }) => {
  await signIn(page);
  await page.goto("/setup?step=store");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.goto("/setup?step=pixel");
  await page.getByRole("button", { name: "Skip this step" }).click();
  await expect(page.getByText("Skipped. Come back any time.")).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-step="pixel"]')).toHaveAttribute("data-status", "skipped");
  await expect(page.getByTestId("setup-score")).toHaveText(/^\d{1,3}%$/);
  await page.getByRole("button", { name: "Do this step after all" }).click();
  await expect(page.getByText("Back on the list.")).toBeVisible();

  const zip = await page.request.get("/api/export/all");
  expect(zip.status()).toBe(200);
  expect(zip.headers()["content-type"]).toBe("application/zip");
  const body = await zip.body();
  expect(body.subarray(0, 2).toString()).toBe("PK");
  for (const name of ["orders.csv", "cogs_ledger.csv", "ad_campaign_spend.csv", "settings.json", "openmargin-export.json", "daily_pnl.csv"])
    expect(body.includes(Buffer.from(name)), name).toBe(true);
  // Signed out: no export.
  const anon = await page.context().browser()!.newContext({ baseURL: AUTH_BASE_URL });
  expect((await anon.request.get("/api/export/all")).status()).toBe(401);
  await anon.close();
});
