import { expect, test } from "@playwright/test";
import { AUTH_BASE_URL, AUTH_PASSWORD } from "../playwright.config";
import { OWNER_EMAIL } from "./helpers";

/**
 * A home server reached over plain HTTP by a host name that is not localhost
 * (http://nas.lan:3000). Browsers only treat localhost as a secure context, so a
 * Secure cookie would be dropped here and the login would loop without a message.
 */
const port = new URL(AUTH_BASE_URL).port;
const LAN_URL = `http://openmargin-nas.test:${port}`;

test.use({
  baseURL: LAN_URL,
  launchOptions: { args: [`--host-resolver-rules=MAP openmargin-nas.test 127.0.0.1`] },
});

test("signing in over plain HTTP on a LAN host name works", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveURL(`${LAN_URL}/login`);
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill(AUTH_PASSWORD);
  await page.getByRole("button", { name: /Sign in|Create owner/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const cookie = (await page.context().cookies()).find((c) => c.name.endsWith("_session"));
  expect(cookie?.secure).toBe(false);
});

test("behind an HTTPS proxy the session cookie is Secure", async ({ browser }) => {
  // 127.0.0.1 counts as a secure context, so the browser keeps a Secure cookie here.
  const context = await browser.newContext({ baseURL: AUTH_BASE_URL, extraHTTPHeaders: { "x-forwarded-proto": "https" } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill(AUTH_PASSWORD);
  await page.getByRole("button", { name: /Sign in|Create owner/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const cookie = (await context.cookies()).find((c) => c.name.endsWith("_session"));
  expect(cookie?.secure).toBe(true);
  await context.close();
});
