import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SHOTS_DIR = process.env.SHOTS_DIR ?? "screenshots";
for (const dir of ["", "halo", "meter"]) mkdirSync(path.join(SHOTS_DIR, dir), { recursive: true });

const PAGES = [
  { path: "/", name: "overview", heading: "Overview" },
  { path: "/ads", name: "ads", heading: "Ads" },
  { path: "/attribution", name: "attribution", heading: "Attribution" },
  { path: "/attribution/pixel", name: "pixel", heading: "Pixel" },
  { path: "/products", name: "products", heading: "Products" },
  { path: "/customers", name: "customers", heading: "Customers" },
  { path: "/connections", name: "connections", heading: "Connections" },
  { path: "/settings", name: "settings", heading: "Costs & settings" },
  { path: "/sync", name: "sync", heading: "Sync log" },
  { path: "/orders", name: "orders", heading: "Orders" },
  { path: "/orders/6101001", name: "order-receipt", heading: "Order #1001" },
  { path: "/data-health", name: "data-health", heading: "Data health" },
  { path: "/profit-change", name: "profit-change", heading: "Why profit changed" },
  { path: "/digest", name: "digest", heading: "Digest & alerts" },
  { path: "/cogs", name: "cogs", heading: "COGS ledger" },
  { path: "/ad-spend", name: "ad-spend", heading: "Other ad spend" },
  { path: "/settings/api", name: "api", heading: "API & MCP" },
  { path: "/?view=all", name: "all-stores", heading: "All stores" },
  { path: "/stores", name: "stores", heading: "Stores & currency" },
  { path: "/setup", name: "setup", heading: "Set up in about 15 minutes." },
  { path: "/today", name: "today", heading: "Today" },
  { path: "/import", name: "import", heading: "Import & export" },
];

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
  // Screenshots show the printed receipt, not the print-in.
  await page.addInitScript(() => sessionStorage.setItem("openmargin-printed", "1"));
}

/** Till, the default theme: every page in light and dark, with screenshots. */
for (const mode of ["light", "dark"] as const) {
  test.describe(`till ${mode}`, () => {
    test.use({ colorScheme: mode });

    for (const p of PAGES) {
      test(`${p.name} renders without console errors`, async ({ page }) => {
        await useTheme(page, "till", mode);
        const errors = trackErrors(page);
        await page.goto(p.path, { waitUntil: "networkidle" });
        await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", "till");
        await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(SHOTS_DIR, `${p.name}-${mode}.png`), fullPage: true });
        expect(errors, errors.join("\n")).toEqual([]);
      });
    }
  });
}

/** Halo and Meter: every page in light and dark, with screenshots, drawn by their own pieces (no Till paper). */
for (const theme of ["halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test.describe(`${theme} ${mode}`, () => {
      test.use({ colorScheme: mode });

      for (const p of PAGES) {
        test(`${p.name} renders without console errors`, async ({ page }) => {
          await useTheme(page, theme, mode);
          const errors = trackErrors(page);
          await page.goto(p.path, { waitUntil: "networkidle" });
          await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
          await expect(page.locator(".paper, .ticket, .stamp")).toHaveCount(0);
          await page.waitForTimeout(300);
          await page.screenshot({ path: path.join(SHOTS_DIR, theme, `${p.name}-${mode}.png`), fullPage: true });
          expect(errors, errors.join("\n")).toEqual([]);
        });
      }
    });
  }
}
