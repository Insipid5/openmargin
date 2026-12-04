import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * v0.5 on the public demo: Today, the guided setup, the Import page (detection and preview; the demo
 * writes nothing) and Google spend from the script, in every theme and mode, wide and at 390 px.
 */

const SHOTS = path.join(process.env.SHOTS_DIR ?? "screenshots", "v05");
mkdirSync(SHOTS, { recursive: true });
const FIXTURES = path.join(process.cwd(), "tests/fixtures/switch");

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function useTheme(page: Page, baseURL: string, theme: string, mode: string) {
  await page.context().addCookies([
    { name: "openmargin-theme", value: theme, url: baseURL },
    { name: "openmargin-mode", value: mode, url: baseURL },
  ]);
  await page.addInitScript(() => sessionStorage.setItem("openmargin-printed", "1"));
}

for (const theme of ["till", "halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`${theme} ${mode}: Today, Setup and Import render natively, without errors or sideways scroll at 390 px`, async ({ page, baseURL }) => {
      await useTheme(page, baseURL!, theme, mode);
      const errors = trackErrors(page);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [p, heading] of [
          ["/today", "Today"],
          ["/setup?step=costs", "Set up in about 15 minutes."],
          ["/import", "Import & export"],
          ["/ad-spend", "Other ad spend"],
        ] as const) {
          await page.goto(p, { waitUntil: "networkidle" });
          await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          const sw = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(sw, `${p} at ${width}px`).toBeLessThanOrEqual(width);
          await page.screenshot({
            path: path.join(SHOTS, `${p.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "")}-${theme}-${mode}-${width}.png`),
            fullPage: width === 390,
          });
        }
      }
      // Today's hero is the theme's own piece: Till's paper, Halo's ring, Meter's dot-matrix screen.
      await page.goto("/today");
      if (theme === "till") await expect(page.getByRole("region", { name: "Today" }).locator(".paper")).toHaveCount(1);
      else await expect(page.getByRole("region", { name: "Today" }).locator(".paper")).toHaveCount(0);
      if (theme === "halo") await expect(page.getByRole("img", { name: /Kept yesterday/ })).toBeVisible();
      if (theme === "meter") await expect(page.locator(".meter-screen .meter-dot").first()).toBeVisible();
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }
}

test("Today: yesterday, the month against the goal and the ad return needed match the API", async ({ page }) => {
  await page.goto("/today");
  const api = await (await page.request.get("/api/v1/today")).json();
  expect(api.month.goal).toBe(25000);
  expect(api.month.text).toMatch(/^Month to date \$/);
  await expect(page.getByTestId("today-pace")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Monthly profit goal" }).locator("..")).toContainText(api.month.text);
  await expect(page.getByTestId("today-returns")).toContainText(`${api.adsToday.breakEvenMer.toFixed(2)}×`);
  await expect(page.getByTestId("today-issues")).toBeVisible();
  // The digest carries the same line.
  await page.goto("/digest");
  const slip = (await page.getByTestId("digest-preview").textContent())!.replace(/\s+/g, " ");
  expect(slip).toContain("Goal: Month to date");
  // The nav has Today first; "/" stays the Overview unless the store picks Today.
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link").first()).toHaveText("Today");
});

test("Setup: score, resumable steps, live checks per step, helpers kept; /welcome lands here", async ({ page }) => {
  await page.goto("/welcome");
  await expect(page).toHaveURL(/\/setup/);
  await expect(page.getByTestId("setup-score")).toHaveText(/\d+%/);
  const steps = page.getByRole("navigation", { name: "Setup steps" }).getByRole("link");
  await expect(steps).toHaveCount(6);
  await page.getByRole("link", { name: /Check costs and revenue/ }).click();
  await expect(page.locator('[data-check="costs-cogs"]')).toContainText("Paper Filters");
  await expect(page.locator('[data-check="costs-reconcile"]')).toContainText("Shopify's order totals");
  await page.goto("/setup?step=shopify");
  await expect(page.locator('[data-check="shopify-sync"]')).toHaveAttribute("data-status", "pass");
  await page.getByRole("button", { name: /How to connect Shopify|Reconnect or change/ }).click();
  await expect(page.locator('[data-help="shop"]')).toContainText("Where do I find this?");
  const api = await (await page.request.get("/api/v1/setup")).json();
  expect(api.steps.map((s: { id: string }) => s.id)).toEqual(["store", "shopify", "costs", "meta", "pixel", "digest"]);
  await expect(page.getByTestId("setup-score")).toHaveText(`${api.score}%`);
});

test("Import: a TikTok report is recognised, mapped and previewed; the read-only demo refuses the import", async ({ page }) => {
  await page.goto("/import");
  await page.getByLabel("CSV file").setInputFiles(path.join(FIXTURES, "tiktok-ads-report.csv"));
  await expect(page.getByTestId("import-preset")).toContainText("TikTok Ads Manager report");
  await expect(page.getByTestId("import-preset")).toContainText("Beta");
  await expect(page.getByLabel("Import into")).toHaveValue("ad_spend");
  await expect(page.getByTestId("import-preview")).toContainText("3 rows to import");
  await expect(page.getByTestId("import-preview")).toContainText("Spark - Morning ritual");
  await expect(page.getByTestId("import-check")).toBeDisabled();
  // A file with a bad row lists it with the reason.
  await page.getByLabel("CSV file").setInputFiles({ name: "costs.csv", mimeType: "text/csv", buffer: Buffer.from("sku;unit cost\nGR-01;€ 4,80\nGR-02;abc\n") });
  await expect(page.getByLabel("Import into")).toHaveValue("cogs");
  await expect(page.getByTestId("import-preview")).toContainText("1 row to import, 1 rejected");
  await page.getByTestId("import-rejected").first().locator("summary").click();
  await expect(page.getByTestId("import-rejected").first()).toContainText('Unit cost "abc" is not a number.');
  await expect(page.getByTestId("export-all")).toHaveAttribute("href", "/api/export/all");
});

test("Google spend from the script shows per campaign on the Ads page; the ingest refuses unknown keys", async ({ page, request }) => {
  await page.goto("/ad-spend");
  await expect(page.getByTestId("google-ads-script")).toContainText("Beta");
  await expect(page.getByTestId("ads-script")).toContainText("UrlFetchApp.fetch");
  await expect(page.getByTestId("script-status")).toContainText("Last push");
  await page.goto("/ads?range=30&channel=google");
  await expect(page.getByRole("main")).toContainText("Search - Brand");
  await expect(page.getByRole("main")).toContainText("Performance Max - All products");
  const res = await request.post(`/api/ingest/ads?k=omi_${"x".repeat(32)}`, { data: { v: 1, source: "google_ads_script", currency: "USD", rows: [] } });
  expect(res.status()).toBe(401);
});
