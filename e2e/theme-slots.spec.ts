import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";

/** Halo and Meter draw their own signature pieces; the intro plays once per session and never with reduced motion. */

async function open(browser: Browser, baseURL: string, theme: string, opts: { reducedMotion?: "reduce"; mode?: string } = {}) {
  const ctx = await browser.newContext({ baseURL, reducedMotion: opts.reducedMotion ?? "no-preference" });
  await ctx.addCookies([
    { name: "openmargin-theme", value: theme, url: baseURL },
    { name: "openmargin-mode", value: opts.mode ?? "light", url: baseURL },
  ]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors };
}

const run = (page: Page, sel: string) => page.locator(sel).first().getAttribute("data-run");

test("halo: the profit ring carves once per session, then shows the result at once", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL!, "halo");
  await page.goto("/?range=30");
  const ring = page.getByRole("region", { name: "Profit ring" });
  await expect(ring.getByRole("img", { name: /Net profit .* of .* net revenue/ })).toBeVisible();
  await expect(ring.locator("[data-halo-intro]")).toHaveAttribute("data-run", /1|done/);
  await expect(ring.locator("[data-halo-intro]")).toHaveAttribute("data-run", "done", { timeout: 3000 });
  await expect(page.locator("html")).toHaveAttribute("data-printed", "", { timeout: 4000 });
  // The animated figure settles on its final value, which is what screen readers get (sr-only copy).
  const figure = ring.locator(".halo-figure [data-final]");
  await expect(figure).toHaveText(/^\$[\d,]+$/);
  await expect(figure).toHaveText((await figure.getAttribute("data-final"))!);
  await expect(ring.locator(".halo-figure .sr-only")).toHaveText((await figure.getAttribute("data-final"))!);
  // The daily chart lives inside the ring's glass sheet, not in a second panel.
  await expect(page.getByRole("heading", { name: "Daily profit and ad spend" })).toHaveCount(1);
  await expect(ring.getByRole("heading", { name: "Daily profit and ad spend" })).toBeVisible();
  await page.reload();
  // Wait until the client has set the attribute after the reload; the first value it gets must be "done" (no second carve).
  await expect(page.locator("[data-halo-intro]").first()).toHaveAttribute("data-run", /.+/);
  expect(await run(page, "[data-halo-intro]")).toBe("done");
  expect(errors, errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("halo: reduced motion shows the final ring without the intro", async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL!, "halo", { reducedMotion: "reduce" });
  await page.goto("/?range=30");
  await expect(page.locator("[data-halo-intro]")).toHaveAttribute("data-run", "done");
  await expect(page.locator("[data-halo-intro] svg")).toBeVisible();
  await expect(page.locator("[data-halo-intro] .halo-figure [data-final]")).toHaveText(/^\$[\d,]+$/);
  await ctx.close();
});

test("meter: the readout powers on once and settles within 1.2 s", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL!, "meter", { mode: "dark" });
  await page.goto("/?range=30");
  const hero = page.getByRole("region", { name: "Profit readout" });
  await expect(hero.getByRole("img", { name: /Net profit per day/ })).toBeVisible();
  const timing = await hero.locator(".meter-needle").evaluate((el) => {
    const s = getComputedStyle(el);
    return { name: s.animationName, total: parseFloat(s.animationDuration) + parseFloat(s.animationDelay) };
  });
  expect(timing.name).toBe("meter-needle");
  expect(timing.total).toBeLessThanOrEqual(1.2);
  const total = hero.getByTestId("meter-total").locator("[data-final]");
  await expect(total).toHaveText(/^\$[\d,]+$/, { timeout: 3000 });
  await expect(total).toHaveText((await total.getAttribute("data-final"))!, { timeout: 3000 });
  await expect(page.locator("html")).toHaveAttribute("data-printed", "", { timeout: 4000 });
  await page.reload();
  expect(await hero.locator(".meter-needle").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  // Products as faders, campaigns as level meters, one LED for the loss.
  await expect(page.getByRole("list", { name: "Gross margin per product" }).locator(".meter-cap")).not.toHaveCount(0);
  await expect(page.getByRole("list", { name: "Campaign ROAS against break-even" }).locator(".meter-segs")).not.toHaveCount(0);
  await expect(page.locator(".meter-loss")).toHaveCount(1);
  expect(errors, errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("meter: reduced motion skips the power-on", async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL!, "meter", { reducedMotion: "reduce" });
  await page.goto("/?range=30");
  const d = await page.locator(".meter-needle").evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));
  expect(d).toBeLessThan(0.01);
  await expect(page.locator(".meter-count")).toHaveAttribute("data-run", "done");
  await ctx.close();
});

for (const theme of ["halo", "meter"] as const) {
  const mark = theme === "halo" ? ".halo-loss" : ".meter-loss";

  test(`${theme}: losses are marked only where money is lost`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL!, theme);
    await page.goto("/ads?range=30");
    await expect(page.locator(mark)).toHaveCount(1);
    await expect(page.locator(mark)).toContainText(/losing −\$/i);
    await page.goto("/profit-change?range=30");
    await expect(page.locator(mark)).toHaveCount(0);
    await ctx.close();
  });

  test(`${theme}: order, bridge and digest use the theme's own pieces`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL!, theme);
    await page.goto("/orders/6101001");
    await expect(page.getByRole("region", { name: "Order receipt" })).toBeVisible();
    if (theme === "halo") await expect(page.getByRole("img", { name: /Profit after ads/ })).toBeVisible();
    else await expect(page.locator(".meter-screen .meter-dot").first()).toBeVisible();
    await page.goto("/profit-change?range=30");
    await expect(page.getByTestId("bridge-total")).toHaveText(/\$/);
    await page.goto("/digest");
    await expect(page.getByTestId("digest-preview")).toBeVisible();
    await expect(page.locator(".paper")).toHaveCount(0);
    await ctx.close();
  });

  test(`${theme}: the sign-in page has its own frame`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, AUTH_BASE_URL, theme, { mode: "dark" });
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1, name: /Sign in/ })).toBeVisible();
    await expect(page.locator(theme === "halo" ? ".panel" : ".meter-device")).toHaveCount(1);
    await expect(page.locator(".paper")).toHaveCount(0);
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test(`${theme}: no sideways scroll at 390 px`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL!, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/", "/ads", "/products", "/customers", "/orders/6101001", "/profit-change", "/digest", "/setup", "/today", "/import", "/settings"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
    }
    await ctx.close();
  });
}
