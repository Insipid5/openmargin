import { expect, test, type Page } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn } from "./helpers";

/**
 * An open tab after a deploy: its server action ids belong to the old build. Rewrite the page's next
 * server action to a bogus Next-Action id and let the real server answer it (x-nextjs-action-not-found),
 * exactly what production answers an old tab.
 */
async function staleNextAction(page: Page) {
  const seen = { count: 0 };
  await page.route("**/*", async (route) => {
    const req = route.request();
    const id = req.headers()["next-action"];
    if (req.method() !== "POST" || !id || seen.count > 0) return route.continue();
    seen.count += 1;
    return route.continue({ headers: { ...req.headers(), "next-action": "00".repeat(21) } });
  });
  return seen;
}

test("a stale server action from a click handler says the app was updated and reloads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const stale = await staleNextAction(page);
  const notFound: string[] = [];
  page.on("response", (r) => {
    if (r.request().headers()["next-action"]) notFound.push(r.headers()["x-nextjs-action-not-found"] ?? "missing");
  });
  const reloaded = page.waitForEvent("framenavigated", { timeout: 15_000 });
  await page.getByTestId("store-switcher").locator("summary").first().click();
  await page.getByRole("list", { name: "Stores" }).getByRole("button").last().click();
  await expect(page.getByText("The app was updated — reloading.")).toBeVisible();
  await reloaded;
  expect(stale.count).toBe(1);
  expect(notFound[0]).toBe("1");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
});

test.describe("a form sent from an old tab", () => {
  test.use({ baseURL: AUTH_BASE_URL });

  test("Connections › Meta: reloads once, fills the account back in and asks to paste the token again", async ({ page, context }) => {
    await signIn(page);
    await context.addCookies([{ name: "openmargin_store", value: "2", url: AUTH_BASE_URL }]);
    await page.goto("/connections");
    await page.getByRole("button", { name: "Reconnect or change Meta Ads credentials" }).click();
    const meta = page.locator('[data-form="meta"]');
    await meta.getByLabel("Ad account ID").fill("act_5550001111");
    await meta.getByRole("button", { name: "Change" }).click();
    await meta.getByLabel("Access token").fill("EAAB-e2e-pasted-token-NEW");

    const stale = await staleNextAction(page);
    let notFound = "";
    page.on("response", (r) => {
      if (r.request().headers()["next-action"] && !notFound) notFound = r.headers()["x-nextjs-action-not-found"] ?? "missing";
    });
    const reloaded = page.waitForEvent("load", { timeout: 15_000 });
    await meta.getByRole("button", { name: "Reconnect Meta" }).click();

    // The error boundary recognises the stale action instead of "Something went wrong".
    await expect(page.getByText(/The app was updated — reloading/)).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await reloaded;
    expect(stale.count).toBe(1);
    expect(notFound).toBe("1");

    // After the reload: the form is open again with the account, and the token is asked for, not lost silently.
    const again = page.locator('[data-form="meta"]');
    await expect(again).toHaveAttribute("data-draft-restored", "");
    await expect(again.getByLabel("Ad account ID")).toHaveValue("act_5550001111");
    const notice = page.locator('[data-update-reload="paste-again"]');
    await expect(notice).toContainText("please paste the Access token again");
    // The token itself was never stored in the browser.
    const stored = await page.evaluate(() => JSON.stringify(sessionStorage));
    expect(stored).not.toContain("EAAB-e2e-pasted-token-NEW");
    // One reload only: no loop.
    await page.waitForTimeout(1500);
    await expect(page.getByRole("heading", { level: 1, name: "Connections" })).toBeVisible();
  });
});
