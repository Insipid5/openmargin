import { expect, test } from "@playwright/test";
import { AUTH_BASE_URL } from "../playwright.config";
import { signIn } from "./helpers";

const FIELDS = ["shop", "clientId", "clientSecret", "account", "meta-token"];

for (const theme of ["till", "halo", "meter"]) {
  test(`${theme}: every connection field has a "Where do I find this?" helper with deep links`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "openmargin-theme", value: theme, url: baseURL! }]);
    await page.goto("/connections");
    for (const id of FIELDS) await expect(page.locator(`[data-help="${id}"]`), id).toHaveCount(1);
    const secret = page.locator('[data-help="clientSecret"]');
    await secret.getByText("Where do I find this?").click();
    await expect(secret.getByRole("link", { name: "Dev Dashboard" })).toHaveAttribute("href", "https://dev.shopify.com/dashboard");
    await expect(secret).toContainText("Reveal");
    const token = page.locator('[data-help="meta-token"]');
    await token.getByText("Where do I find this?").click();
    await expect(token.getByRole("link", { name: "Graph API Explorer" })).toHaveAttribute("href", "https://developers.facebook.com/tools/explorer/");
    await expect(token).toContainText("ads_read");
    await expect(token).toContainText("Generate Access Token");
    const account = page.locator('[data-help="account"]');
    await account.getByText("Where do I find this?").click();
    await expect(account).toContainText("act_");
  });
}

test("pixel setup links straight to Shopify's Customer events", async ({ page }) => {
  await page.goto("/attribution/pixel");
  await expect(page.getByRole("link", { name: "Settings › Customer events" })).toHaveAttribute("href", "https://admin.shopify.com/settings/customer_events");
});

test.describe("reconnect keeps what is saved", () => {
  test.use({ baseURL: AUTH_BASE_URL });

  test("saved shop, client ID and account are filled in; secrets show as saved and are never sent to the browser", async ({ page, context }) => {
    await signIn(page);
    await context.addCookies([{ name: "openmargin_store", value: "2", url: AUTH_BASE_URL }]);
    const res = await page.goto("/connections");
    const html = (await res?.text()) ?? "";
    expect(html).not.toContain("e2e-saved-client-secret-XYZ");
    expect(html).not.toContain("EAAB-e2e-saved-meta-token-XYZ");

    await page.getByRole("button", { name: "Reconnect or change Shopify credentials" }).click();
    const shopify = page.locator('[data-form="shopify"]');
    await expect(shopify.getByLabel("Shop domain")).toHaveValue("tea-e2e.myshopify.com");
    await expect(shopify.getByLabel("Client ID")).toHaveValue("e2e-client-id-0123");
    await expect(shopify.locator("[data-saved-secret]")).toHaveText("•••• saved");
    await expect(shopify.getByRole("button", { name: "Reconnect Shopify" })).toBeEnabled();
    await shopify.getByRole("button", { name: "Change" }).click();
    await expect(shopify.getByLabel("Client secret")).toHaveValue("");
    await expect(shopify.getByLabel("Client secret")).not.toHaveAttribute("required", "");

    await page.getByRole("button", { name: "Reconnect or change Meta Ads credentials" }).click();
    const meta = page.locator('[data-form="meta"]');
    await expect(meta.getByLabel("Ad account ID")).toHaveValue("act_1234567890");
    await expect(meta.locator("[data-saved-secret]")).toHaveText("•••• saved");
    await expect(meta.getByRole("button", { name: "Reconnect Meta" })).toBeEnabled();
  });
});
