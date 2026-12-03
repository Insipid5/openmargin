import { expect, test } from "@playwright/test";

const bg = (page: import("@playwright/test").Page) => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

test("a new browser gets the install default and follows the system mode", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "till");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "system");
});

test("switching theme and mode in the sidebar applies at once and survives a reload", async ({ page, context }) => {
  await page.goto("/");
  await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Halo" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "halo");
  await page.getByRole("radiogroup", { name: "Colour mode" }).getByRole("radio", { name: "Dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  const cookies = Object.fromEntries((await context.cookies()).map((c) => [c.name, c.value]));
  expect(cookies["openmargin-theme"]).toBe("halo");
  expect(cookies["openmargin-mode"]).toBe("dark");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "halo");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  await expect(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Halo" })).toHaveAttribute("aria-checked", "true");
});

test("the settings picker switches theme with live previews and keeps it across pages", async ({ page }) => {
  await page.goto("/settings");
  const picker = page.getByRole("region", { name: "Appearance" });
  await expect(picker.locator("[data-theme=meter][data-mode]")).toHaveCount(1);
  await picker.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: /Meter/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "meter");
  await picker.getByRole("radiogroup", { name: "Colour mode" }).getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light");
  await expect(picker.getByRole("button", { name: "Make Meter the default" })).toBeDisabled();
  await page.goto("/ads");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "meter");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light");
});

test.describe("no flash", () => {
  test.use({ javaScriptEnabled: false });

  test("the server renders the saved theme, so the first paint is already right", async ({ page, context, baseURL }) => {
    await context.addCookies([
      { name: "openmargin-theme", value: "till", url: baseURL! },
      { name: "openmargin-mode", value: "dark", url: baseURL! },
    ]);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    expect(await bg(page)).toBe("rgb(7, 11, 36)");

    await context.addCookies([{ name: "openmargin-mode", value: "light", url: baseURL! }]);
    await page.goto("/");
    expect(await bg(page)).toBe("rgb(231, 234, 243)");
  });

  test("system mode follows the operating system without any script", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, colorScheme: "dark" });
    const page = await ctx.newPage();
    await page.goto(`${baseURL}/`);
    await expect(page.locator("html")).toHaveAttribute("data-mode", "system");
    expect(await bg(page)).toBe("rgb(7, 11, 36)");
    await ctx.close();
  });

  test("an unknown cookie value falls back to the default", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "openmargin-theme", value: "<script>", url: baseURL! }]);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "till");
  });
});

test("the receipt prints once per session and not at all with reduced motion", async ({ browser, baseURL }) => {
  const anim = (page: import("@playwright/test").Page) => page.locator(".paper[data-print]").evaluate((el) => getComputedStyle(el).animationName);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/`);
  expect(await anim(page)).toContain("till-print");
  await expect(page.locator("html")).toHaveAttribute("data-printed", "", { timeout: 4000 });
  await page.reload();
  expect(await anim(page)).toBe("none");
  await ctx.close();

  const still = await browser.newContext({ reducedMotion: "reduce" });
  const p2 = await still.newPage();
  await p2.goto(`${baseURL}/`);
  const duration = await p2.locator(".paper[data-print]").evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));
  expect(duration).toBeLessThan(0.01);
  await expect(p2.getByTestId("receipt-total")).not.toHaveText("$0");
  await still.close();
});

test("loss stamps appear only on real losses", async ({ page }) => {
  await page.goto("/ads?range=30");
  await expect(page.locator(".stamp")).toHaveCount(1);
  await expect(page.locator(".stamp")).toContainText("Losing −$");
  await page.goto("/profit-change?range=30");
  // Profit is positive in the demo: no stamp, even where lines went down.
  await expect(page.locator(".stamp")).toHaveCount(0);
});
