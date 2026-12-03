import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * v0.4 pixel attribution on the public demo: the Attribution page with its model switcher,
 * the Pixel setup page and an order's journey, in every theme and mode, wide and at 390 px.
 */

const SHOTS = path.join(process.env.SHOTS_DIR ?? "screenshots", "v04");
mkdirSync(SHOTS, { recursive: true });

/** A recent order of the coffee store that the demo pixel saw being placed. */
async function matchedOrder(page: Page): Promise<string> {
  await page.goto("/orders?range=7");
  const hrefs = await page.locator('main a[href^="/orders/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const href of hrefs.slice(0, 40)) {
    const id = href.split("/").pop()!;
    const res = await page.request.get(`/api/v1/attribution/journey?order=${id}`);
    const body = await res.json();
    if (body.matched && body.touchpoints.length >= 2) return href;
  }
  throw new Error("no matched order with two or more visits in the last 7 days");
}

test("attribution: models share exactly the matched revenue, the switcher and lookback work", async ({ page, request }) => {
  await page.goto("/attribution?range=30");
  await expect(page.getByRole("heading", { level: 1, name: "Attribution" })).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Attribution model" });
  await expect(tabs.getByRole("tab", { name: "Last non-direct click" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("table", { name: "Attributed revenue and profit by channel" })).toContainText("Meta ads");
  await expect(page.getByRole("table", { name: "Pixel-attributed revenue against Meta-reported revenue per campaign" })).toContainText("Prospecting | Advantage+ Shopping");
  await expect(page.getByTestId("unmatched")).toContainText("Not matched to a pixel journey");

  await tabs.getByRole("tab", { name: "Linear" }).click();
  await expect(page).toHaveURL(/model=linear/);
  await expect(page.getByRole("tab", { name: "Linear" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Channels · Linear" })).toBeVisible();
  await page.getByRole("navigation", { name: "Lookback window" }).getByRole("link", { name: "7d" }).click();
  await expect(page).toHaveURL(/lookback=7/);
  await expect(page.getByRole("navigation", { name: "Lookback window" }).getByRole("link", { name: "7d" })).toHaveAttribute("aria-current", "page");

  // The API agrees: every model's channels add up to the matched revenue to the cent.
  for (const model of ["first_click", "last_click", "last_non_direct", "linear", "position_based"]) {
    const res = await request.get(`/api/v1/attribution?range=30&model=${model}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    const cents = body.channels.reduce((s: number, c: { revenue: number }) => s + Math.round(c.revenue * 100), 0);
    expect(cents, model).toBe(Math.round(body.matchedRevenue * 100));
    expect(body.matchRate).toBeGreaterThan(0.7);
  }
  expect((await request.get("/api/v1/attribution?model=nope")).status()).toBe(400);
  expect((await request.get("/api/v1/attribution?lookback=365")).status()).toBe(400);
});

test("an order receipt shows the customer journey with each model's credit", async ({ page }) => {
  const href = await matchedOrder(page);
  await page.goto(href);
  const journey = page.getByTestId("order-journey");
  await expect(journey.getByRole("heading", { name: "Customer journey" })).toBeVisible();
  await expect(journey.getByRole("list", { name: "Visits before the order" }).locator("li")).not.toHaveCount(0);
  await expect(journey.getByRole("table", { name: "Revenue credit per visit under each attribution model" })).toContainText("Position-based");
  // An order from before the pixel was installed says so instead.
  await page.goto("/orders/6101001");
  await expect(page.getByTestId("order-journey")).toContainText("The pixel did not see this order being placed");
});

test("the pixel page shows the snippet and that events arrive; the demo refuses new events", async ({ page, request, baseURL }) => {
  await page.goto("/attribution/pixel");
  await expect(page.getByRole("heading", { level: 1, name: "Pixel" })).toBeVisible();
  const code = await page.getByTestId("pixel-snippet").textContent();
  expect(code).toContain(`${baseURL}/api/pixel?k=omp_`);
  expect(code).toContain("init.customerPrivacy");
  expect(code).toContain('analytics.subscribe("checkout_completed"');
  await expect(page.getByTestId("install-check")).toContainText("Receiving events");
  const key = /k=(omp_[\w-]{32})/.exec(code!)![1]!;
  const res = await request.post(`/api/pixel?k=${key}`, {
    headers: { origin: "https://northboundcoffee.example", "content-type": "text/plain" },
    data: JSON.stringify({ v: 1, id: "e2e-1", n: "page_viewed", t: Date.now(), vid: "e2evisitor000001", u: "https://northboundcoffee.example/" }),
  });
  expect(res.status()).toBe(403);
  expect(await res.json()).toEqual({ error: "The demo is read-only." });
});

for (const theme of ["till", "halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`attribution pages look right in ${theme} ${mode}`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ colorScheme: mode, baseURL });
      await context.addCookies([
        { name: "openmargin-theme", value: theme, url: baseURL! },
        { name: "openmargin-mode", value: mode, url: baseURL! },
      ]);
      await context.addInitScript(() => sessionStorage.setItem("openmargin-printed", "1"));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
      page.on("console", (m) => (m.type() === "error" ? errors.push(`${page.url()}: ${m.text()}`) : undefined));
      const order = await matchedOrder(page);

      for (const [name, url] of [
        ["attribution", "/attribution?range=30"],
        ["pixel", "/attribution/pixel"],
        ["journey", order],
      ] as const) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(url, { waitUntil: "networkidle" });
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}.png`), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(url, { waitUntil: "networkidle" });
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}-390.png`), fullPage: true });
        // Nothing scrolls sideways at 390 px except tables inside their own scroll box.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${name} overflows at 390 px`).toBeLessThanOrEqual(0);
      }
      expect(errors, errors.join("\n")).toEqual([]);
      await context.close();
    });
  }
}
