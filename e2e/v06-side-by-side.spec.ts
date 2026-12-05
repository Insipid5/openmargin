import { expect, test, type Page } from "@playwright/test";

/** v0.6 on the demo: the Side-by-side check, its five live checks and a compared file, in every theme. */

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

for (const theme of ["till", "halo", "meter"] as const) {
  test(`${theme}: five checks, a sample report compared line by line, no sideways scroll at 390 px`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "openmargin-theme", value: theme, url: baseURL! }]);
    const errors = trackErrors(page);
    await page.goto("/side-by-side", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "Side-by-side check" })).toBeVisible();
    await expect(page.getByTestId("trust-checks").locator("[data-check]")).toHaveCount(5);
    await page.getByTestId("sbs-sample").click();
    const result = page.getByTestId("sbs-result");
    await expect(result).toContainText("100% of day-lines match");
    await expect(result.locator('[data-metric="totalSales"]')).toHaveAttribute("data-tone", "success");
    await page.getByRole("button", { name: "Show every day" }).click();
    await expect(page.getByRole("table", { name: /Day by day/ }).locator("tbody tr")).toHaveCount(21);
    await page.setViewportSize({ width: 390, height: 900 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(sw).toBeLessThanOrEqual(390);
    expect(errors, errors.join("\n")).toEqual([]);
  });
}
