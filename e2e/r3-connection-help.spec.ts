import { expect, test, type Page } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn } from "./helpers";

const THEMES = ["till", "halo", "meter"];

/** Every numbered step list on the page: each item has its own text and exactly one number. */
async function checkSteps(page: Page) {
  const lists = page.locator("ol.steps");
  const items = await lists.locator(":scope > li").evaluateAll((lis) =>
    lis.map((li) => ({
      text: (li as HTMLElement).innerText.trim(),
      raw: (li.textContent ?? "").trim(),
      marker: getComputedStyle(li, "::before").content,
      listStyle: getComputedStyle(li.parentElement!).listStyleType,
      visible: (li as HTMLElement).checkVisibility(),
    })),
  );
  expect(items.length).toBeGreaterThan(0);
  for (const it of items) {
    expect(it.visible, `hidden step: ${it.raw}`).toBe(true);
    expect(it.text.length, `empty step after: ${JSON.stringify(items.map((i) => i.text.slice(0, 20)))}`).toBeGreaterThan(3);
    // One number: drawn by ::before only, never a native marker and never inside the text ("1In Meta…").
    expect(it.listStyle).toBe("none");
    expect(it.marker).toMatch(/counter|^"\d+\.?"/);
    expect(it.raw).not.toMatch(/^\d/);
  }
  return items.length;
}

for (const theme of THEMES) {
  test(`${theme}: connection guides and "Where do I find this?" helpers have one number and text in every step`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "openmargin-theme", value: theme, url: baseURL! }]);
    await page.goto("/connections");
    // Closed helpers render no list at all, so nothing can show (or be read as) empty numbers.
    await expect(page.locator("[data-help] li")).toHaveCount(0);
    for (const summary of await page.locator("[data-help] summary").all()) await summary.click();
    for (const id of ["shop", "clientId", "clientSecret", "account", "meta-token"]) {
      await expect(page.locator(`[data-help="${id}"] li`).first(), id).toBeVisible();
    }
    const n = await checkSteps(page);
    expect(n).toBeGreaterThanOrEqual(13 + 9);
    const firstGuide = page.locator("ol.steps-guide").nth(1).locator("li").first();
    await expect(firstGuide).toHaveText(/^In Meta Business Settings/);
  });

  test(`${theme}: pixel setup steps have one number and text in every step`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "openmargin-theme", value: theme, url: baseURL! }]);
    await page.goto("/attribution/pixel");
    expect(await checkSteps(page)).toBe(5);
  });
}

test.describe("currency and time zone notes", () => {
  test.use({ baseURL: AUTH_BASE_URL });

  test("a store currency that differs from Shopify's links to Stores & currency with the field filled in", async ({ page, context }) => {
    await signIn(page);
    await context.addCookies([{ name: "openmargin_store", value: "2", url: AUTH_BASE_URL }]);
    // Put the store on another currency than the one Shopify reports (EUR).
    await page.goto("/stores");
    const field = page.locator("#store-currency-2");
    await field.fill("RSD");
    await page.locator('[data-form="store-currency-2"]').getByRole("button", { name: "Change" }).click();
    await expect(page.getByText("The store now reports in RSD (was EUR).")).toBeVisible();

    try {
      for (const theme of THEMES) {
        await context.addCookies([{ name: "openmargin-theme", value: theme, url: AUTH_BASE_URL }]);
        await page.goto("/connections");
        const note = page.locator("[data-shopify-currency]");
        await expect(note).toContainText("Shopify reports this shop in EUR now; this store is set to RSD.");
        await expect(note.getByRole("link")).toHaveText("Change the store currency from RSD to EUR");
      }
      await page.locator("[data-shopify-currency]").getByRole("link").click();
      await expect(page).toHaveURL(/\/stores\?store=2&currency=EUR&reason=shopify#store-currency-2$/);
      await expect(field).toHaveValue("EUR");
      await expect(field).toBeFocused();
      await expect(page.locator("#store-currency-2-note")).toHaveText("From RSD to EUR: Shopify reports EUR now. Press Change to save.");
    } finally {
      await page.goto("/stores?store=2&currency=EUR");
      await page.locator('[data-form="store-currency-2"]').getByRole("button", { name: "Change" }).click();
      await expect(page.getByText(/The store now reports in EUR|already reports in EUR/)).toBeVisible();
    }
    await page.goto("/connections");
    await expect(page.locator("[data-shopify-currency]")).toHaveCount(0);
  });

  test("an ad account whose days start at other hours explains the impact; same offsets under another name say nothing", async ({ page, context }) => {
    await signIn(page);
    await context.addCookies([{ name: "openmargin_store", value: "2", url: AUTH_BASE_URL }]);
    const setTimezone = async (tz: string) => {
      await page.goto("/settings");
      await page.getByLabel("Timezone").fill(tz);
      await page.getByRole("button", { name: /Save/ }).first().click();
      await expect(page.getByText("Settings saved.", { exact: false })).toBeVisible();
    };
    await page.goto("/settings");
    const before = await page.getByLabel("Timezone").inputValue();
    await setTimezone("America/New_York");
    try {
      for (const theme of THEMES) {
        await context.addCookies([{ name: "openmargin-theme", value: theme, url: AUTH_BASE_URL }]);
        await page.goto("/connections");
        const note = page.locator("[data-timezone-note]");
        await expect(note).toContainText("The ad account’s days (Europe/Berlin) start up to 6 hours apart from the store’s (America/New_York)");
        await expect(note.locator("[data-timezone-impact]")).toContainText("keep the store’s own time zone");
        // Never advice to move the store to the ad account's zone.
        await expect(note).not.toContainText("pick Europe/Berlin");
      }
      // Europe/Luxembourg has the same offsets as Europe/Berlin all year: no note.
      await setTimezone("Europe/Luxembourg");
      await page.goto("/connections");
      await expect(page.locator("[data-timezone-note]")).toHaveCount(0);
    } finally {
      await setTimezone(before === "America/New_York" ? "Europe/Berlin" : before);
    }
  });
});
