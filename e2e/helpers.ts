import { expect, type Page } from "@playwright/test";
import { AUTH_PASSWORD } from "../playwright.config";

/** The owner of the password-protected e2e install. The first sign-in with ADMIN_PASSWORD creates it. */
export const OWNER_EMAIL = "owner@example.com";

/** Signs in on the login page and waits for the Overview. Works for the first sign-in (owner bootstrap) too. */
export async function signIn(page: Page, email = OWNER_EMAIL, password = AUTH_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /Sign in|Create owner and sign in/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
}
