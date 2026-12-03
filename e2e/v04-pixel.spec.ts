import { expect, test, type APIRequestContext } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn } from "./helpers";

/**
 * v0.4 pixel ingest on a password-protected install (the generated coffee store as store 1):
 * events from the shop arrive and show in the install check, other origins are refused and
 * can be allowed with one click, and rotating the key stops the old snippet.
 */
test.use({ baseURL: AUTH_BASE_URL });
test.describe.configure({ mode: "serial" });

const SHOP = "https://northboundcoffee.example";
const run = Date.now().toString(36);

const post = (request: APIRequestContext, key: string, origin: string | null, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  request.post(`/api/pixel?k=${key}`, {
    headers: { "content-type": "text/plain", ...(origin ? { origin } : {}), ...headers },
    data: JSON.stringify({ v: 1, id: `e2e-${run}-${Math.random()}`, n: "page_viewed", t: Date.now(), vid: `e2e${run}visitor`, u: `${SHOP}/products/x?utm_source=facebook`, ...extra }),
  });

test("events from the shop arrive; other origins are refused, listed and can be allowed; a rotated key stops the old one", async ({ page, request }) => {
  await signIn(page);
  await page.goto("/attribution/pixel");
  const code = (await page.getByTestId("pixel-snippet").textContent())!;
  const key = /k=(omp_[\w-]{32})/.exec(code)![1]!;
  expect(code).toContain(`${AUTH_BASE_URL}/api/pixel?k=${key}`);

  const ok = await post(request, key, SHOP);
  expect(ok.status()).toBe(204);
  expect(ok.headers()["access-control-allow-origin"]).toBe(SHOP);
  // Shopify's sandboxed custom pixel sends Origin: null; its Referer is the shop.
  const sandboxed = await post(request, key, "null", {}, { referer: `${SHOP}/wpm@1/custom/web-pixel-1/sandbox/modern/` });
  expect(sandboxed.status()).toBe(204);
  expect(sandboxed.headers()["access-control-allow-origin"]).toBe("null");

  expect((await post(request, `omp_${"x".repeat(32)}`, SHOP)).status()).toBe(401);
  expect((await post(request, key, "https://other-shop.example")).status()).toBe(403);
  const huge = await request.post(`/api/pixel?k=${key}`, { headers: { origin: SHOP, "content-type": "text/plain" }, data: "x".repeat(20_000) });
  expect(huge.status()).toBe(413);

  await page.reload();
  await expect(page.getByTestId("last-event")).toContainText("just now");
  const refused = page.getByTestId("install-check").getByRole("listitem").filter({ hasText: "Refused https://other-shop.example" });
  await expect(refused).toBeVisible();
  await refused.getByRole("button", { name: "Allow this address" }).click();
  // Allowed: it leaves the refused list.
  await expect(refused).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Allowed shop addresses")).toHaveValue(/https:\/\/other-shop\.example/);
  expect((await post(request, key, "https://other-shop.example")).status()).toBe(204);

  // Lookback and addresses are saved through the form; bad input is refused.
  await page.getByLabel("Allowed shop addresses").fill(`${SHOP}\nnot a domain`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/is not a shop address/)).toBeVisible();
  await page.getByLabel("Allowed shop addresses").fill(SHOP);
  await page.getByLabel("Lookback window (days)").fill("14");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expect((await post(request, key, "https://other-shop.example")).status()).toBe(403);
  await page.goto("/attribution");
  await expect(page.getByRole("navigation", { name: "Lookback window" }).getByRole("link", { name: "14d" })).toHaveAttribute("aria-current", "page");

  await page.goto("/attribution/pixel");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Rotate key" }).click();
  await expect(page.getByText(/New key\./)).toBeVisible();
  expect((await post(request, key, SHOP)).status()).toBe(401);
  await page.reload();
  const fresh = /k=(omp_[\w-]{32})/.exec((await page.getByTestId("pixel-snippet").textContent())!)![1]!;
  expect(fresh).not.toBe(key);
  expect((await post(request, fresh, SHOP)).status()).toBe(204);

  // Put the lookback back for other suites.
  await page.getByLabel("Lookback window (days)").fill("30");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
});
