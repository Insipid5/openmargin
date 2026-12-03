import { expect, test, type Page } from "@playwright/test";

/** Round 4: one net profit in every theme, the Orders pages and Losses view, the product sales bridge. */

async function heroFigure(page: Page) {
  await page.goto("/?range=30");
  // The settled figure (screen readers and text readers get only this one).
  const final = page.locator("main [data-final]").first();
  await expect(final).toHaveAttribute("data-final", /^-?\$[\d,]+$/);
  return final.getAttribute("data-final");
}

test("every theme shows the same net profit in its hero", async ({ page, context, baseURL }) => {
  const figures: Record<string, string | null> = {};
  for (const theme of ["till", "halo", "meter"]) {
    await context.addCookies([{ name: "openmargin-theme", value: theme, url: baseURL! }]);
    figures[theme] = await heroFigure(page);
  }
  expect(figures.halo).toBe(figures.till);
  expect(figures.meter).toBe(figures.till);
});

test("orders come 50 a page, and the Losses view opens the day's first loss as a receipt with a LOSS stamp", async ({ page }) => {
  await page.goto("/orders?range=30");
  await expect(page.locator("[data-orders-page]")).toHaveText(/^Page 1 of \d+$/);
  await expect(page.locator("main table tbody tr")).toHaveCount(50);
  await page.getByRole("link", { name: "Older →" }).click();
  await expect(page.locator("[data-orders-page]")).toHaveText(/^Page 2 of \d+$/);
  await expect(page).toHaveURL(/page=2/);

  await page.goto("/orders?range=1&view=losses");
  await expect(page.getByRole("heading", { name: "Orders that lost money before ads" })).toBeVisible();
  const rows = page.locator("main table tbody tr");
  expect(await rows.count()).toBeGreaterThanOrEqual(1);
  await page.locator("main table a[href^='/orders/']").first().click();
  await expect(page.getByText("Profit after ads").first()).toBeVisible();
  await expect(page.getByText(/^Loss\s+[−-]\$/).first()).toBeVisible();
});

test("Products says how its net product sales add up to the Overview's net revenue", async ({ page }) => {
  await page.goto("/products?range=30");
  const sub = await page.getByText(/^Overview net revenue \$[\d,]+$/).textContent();
  await page.goto("/?range=30");
  const overview = page.locator("main").getByText(sub!.replace("Overview net revenue ", ""), { exact: true });
  await expect(overview.first()).toBeVisible();
});

test("on a phone, a wide table says it scrolls sideways and the setup menu is folded", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/orders?range=30");
  await expect(page.locator("[data-scroll-hint]").first()).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Connections" })).toBeHidden();
  await dialog.getByRole("button", { name: /^Setup \(\d+\)$/ }).click();
  await dialog.getByRole("link", { name: "Connections" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Connections" })).toBeVisible();
});
