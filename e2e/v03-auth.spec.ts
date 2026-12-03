import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_BASE_URL, AUTH_PASSWORD } from "../playwright.config";
import { totpCode, totpStep } from "../src/lib/totp";
import { OWNER_EMAIL, signIn } from "./helpers";

/**
 * v0.3 on a password-protected install with two stores (the coffee store is store 1,
 * the tea store store 2): invitations, roles, per-store access, two-factor sign-in,
 * signing out everywhere, the audit log and the ADMIN_PASSWORD recovery path.
 * Nothing of a store may reach someone without access to it: not pages, not RSC
 * payloads, not the API, not MCP.
 */
test.use({ baseURL: AUTH_BASE_URL });
test.describe.configure({ mode: "serial" });

const SHOTS = path.join(process.env.SHOTS_DIR ?? "screenshots", "v03");
mkdirSync(SHOTS, { recursive: true });

/** Data that only exists in store 1 (the coffee store). */
const STORE1_SECRETS = ["Prospecting | Broad | Creators", "Cold Brew Kit", "America/New_York", "FLT-100", "TikTok Ads (manual)", "Google Sheets (demo)", "#1001", "northboundcoffee.example"];
/** Data that only exists in store 2 (the tea store). */
const STORE2_MARK = "Kyoto Sencha";

const PAGES: { path: string; segments: (string | [string, string, string])[] }[] = [
  { path: "/", segments: [] },
  { path: "/ads", segments: ["ads"] },
  { path: "/products", segments: ["products"] },
  { path: "/customers", segments: ["customers"] },
  { path: "/connections", segments: ["connections"] },
  { path: "/settings", segments: ["settings"] },
  { path: "/sync", segments: ["sync"] },
  { path: "/orders", segments: ["orders"] },
  { path: "/orders/6101001", segments: ["orders", ["id", "6101001", "d"]] },
  { path: "/data-health", segments: ["data-health"] },
  { path: "/profit-change", segments: ["profit-change"] },
  { path: "/digest", segments: ["digest"] },
  { path: "/cogs", segments: ["cogs"] },
  { path: "/ad-spend", segments: ["ad-spend"] },
  { path: "/settings/api", segments: ["settings", "api"] },
  { path: "/attribution", segments: ["attribution"] },
  { path: "/attribution/pixel", segments: ["attribution", "pixel"] },
  { path: "/?view=all", segments: [] },
];

function rscHeaders(segments: (string | [string, string, string])[]) {
  let tree: unknown = ["__PAGE__", {}];
  // Next 16's router state: a dynamic segment is [name, value, type, staticSiblings]; no root-layout flag.
  for (const s of [...segments].reverse()) tree = [typeof s === "string" ? s : [...s, null], { children: tree }];
  const state = ["", { children: ["(app)", { children: tree }] }, null, null];
  return { RSC: "1", "Next-Router-State-Tree": encodeURIComponent(JSON.stringify(state)) };
}

const run = Date.now().toString(36);
const ANALYST = { email: `analyst-${run}@example.com`, name: "Ana Lyst", password: "analyst-password-123" };
const ADMIN = { email: `admin-${run}@example.com`, name: "Ada Min", password: "admin-password-12345" };

/** As the owner: an invitation link for a role and some stores. */
async function invite(page: Page, role: "admin" | "analyst", stores: string[], email?: string): Promise<string> {
  await page.goto("/team");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Create invitation link" }) });
  await form.getByLabel("Role").selectOption(role);
  if (email) await form.getByLabel("Email (optional)").fill(email);
  for (const s of stores) await form.getByLabel(s).check();
  await form.getByRole("button", { name: "Create invitation link" }).click();
  await expect(page.getByText("Copy the link now: it is shown only once.")).toBeVisible();
  return page.getByLabel("Invitation link (works once)").inputValue();
}

async function accept(browser: Browser, link: string, who: { email: string; name: string; password: string }) {
  const context = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const page = await context.newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill(who.name);
  const email = page.getByLabel("Email");
  if (!(await email.inputValue())) await email.fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByLabel("Repeat the password").fill(who.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  return { context, page };
}

test("the owner invites an analyst to the tea store only; the analyst sees nothing of the coffee store", async ({ page, browser }) => {
  await signIn(page);
  const link = await invite(page, "analyst", ["Fjord & Leaf Tea"], ANALYST.email);
  expect(link).toMatch(/\/invite\/[\w-]{43}$/);
  const { context, page: analyst } = await accept(browser, link, ANALYST);

  // The link worked once.
  const again = await context.request.get(link);
  expect(await again.text()).toContain("This invitation link has expired, was revoked or was already used.");

  // The analyst lands on the tea store; the coffee store is not offered, even when asked for.
  await analyst.goto("/products?range=90");
  await expect(analyst.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
  await expect(analyst.locator("main")).toContainText(STORE2_MARK);
  await context.addCookies([{ name: "openmargin_store", value: "1", url: AUTH_BASE_URL }]);
  for (const p of PAGES) {
    const html = await (await context.request.get(p.path)).text();
    for (const s of STORE1_SECRETS) expect(html, `${p.path} leaked "${s}"`).not.toContain(s);
    const rsc = await (await context.request.get(`${p.path}${p.path.includes("?") ? "&" : "?"}_rsc=e2e`, { headers: rscHeaders(p.segments) })).text();
    for (const s of STORE1_SECRETS) expect(rsc, `RSC ${p.path} leaked "${s}"`).not.toContain(s);
  }
  // Control: the same requests do show store 2's data, so the checks above test something real.
  expect(await (await context.request.get("/products?range=90")).text()).toContain(STORE2_MARK);

  // API with the analyst's session: store 1 is refused, store 2 answers in EUR.
  expect((await context.request.get("/api/v1/summary?range=30&store=1")).status()).toBe(403);
  expect((await context.request.get("/api/v1/attribution?range=30&store=1")).status()).toBe(403);
  expect((await context.request.get("/api/v1/attribution/journey?order=%231001&store=1")).status()).toBe(403);
  const own = await context.request.get("/api/v1/summary?range=30&store=2");
  expect(own.status()).toBe(200);
  expect((await own.json()).currency).toBe("EUR");
  expect((await (await context.request.get("/api/v1/stores")).json()).stores.map((s: { id: number }) => s.id)).toEqual([2]);
  const csv = await (await context.request.get("/api/export/daily?range=30")).text();
  expect(csv).toContain("Net profit");
  // Owner-only pages send an analyst back to the Overview.
  await analyst.goto("/team");
  await expect(analyst).toHaveURL(/\/$/);
  await analyst.goto("/stores");
  await expect(analyst).toHaveURL(/\/$/);
  await context.close();
});

test("an analyst cannot change settings: the forms are off and the server refuses a forced submit", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const page = await context.newPage();
  await signIn(page, ANALYST.email, ANALYST.password);
  await page.goto("/settings");
  await expect(page.getByText("Your role is Analyst")).toBeVisible();
  const save = page.getByRole("button", { name: "Save settings" });
  await expect(save).toBeDisabled();
  // Turn the form back on in the browser and submit anyway: the server action must say no.
  await page.evaluate(() => document.querySelectorAll("input, select, textarea, button, fieldset").forEach((el) => el.removeAttribute("disabled")));
  await page.getByLabel(/Monthly fixed costs/).fill("123456");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText(/Your role is Analyst: you can view reports but not change anything/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Monthly fixed costs/)).not.toHaveValue("123456");
  // No tokens for analysts either.
  await page.goto("/settings/api");
  await expect(page.getByRole("button", { name: "Create read-only token" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Sync now" }).first()).toBeDisabled();
  await context.close();
});

test("API tokens are scoped to a store or to every store, for the API and MCP", async ({ page, playwright }) => {
  await signIn(page);
  await page.goto("/settings/api");
  const create = async (name: string, scope: "store" | "all") => {
    await page.getByLabel("Token name").fill(name);
    await page.getByLabel("Can read").selectOption(scope);
    await page.getByRole("button", { name: "Create read-only token" }).click();
    const value = await page.getByLabel("Your new token").inputValue();
    await page.reload();
    return value;
  };
  const one = await create(`store-one ${run}`, "store");
  const all = await create(`all-stores ${run}`, "all");
  const api = await playwright.request.newContext({ baseURL: AUTH_BASE_URL });
  const h = (t: string) => ({ Authorization: `Bearer ${t}` });
  expect((await api.get("/api/v1/summary?range=30", { headers: h(one) })).status()).toBe(200);
  expect((await api.get("/api/v1/summary?range=30&store=2", { headers: h(one) })).status()).toBe(403);
  expect((await api.get(`/api/v1/daily.csv?range=7&store=2&token=${one}`)).status()).toBe(403);
  expect((await (await api.get("/api/v1/summary?range=30&store=2", { headers: h(all) })).json()).currency).toBe("EUR");
  expect((await api.get("/api/v1/summary?range=30&store=abc", { headers: h(all) })).status()).toBe(400);

  const mcp = async (token: string, method: string, params?: unknown) => (await (await api.post("/api/mcp", { headers: h(token), data: { jsonrpc: "2.0", id: 1, method, params } })).json()).result;
  expect((await mcp(all, "tools/call", { name: "list_stores", arguments: {} })).structuredContent.stores).toHaveLength(2);
  expect((await mcp(one, "tools/call", { name: "list_stores", arguments: {} })).structuredContent.stores.map((s: { id: number }) => s.id)).toEqual([1]);
  const refused = await mcp(one, "tools/call", { name: "get_profit_summary", arguments: { range: "30", store: 2 } });
  expect(refused.isError).toBe(true);
  expect(JSON.stringify(refused)).not.toContain("netProfit");
  const tea = await mcp(all, "tools/call", { name: "get_profit_summary", arguments: { range: "30", store: 2 } });
  expect(tea.structuredContent.currency).toBe("EUR");
  await api.dispose();
});

test("an admin of the tea store changes its settings but not the coffee store's, and cannot manage the team", async ({ page, browser }) => {
  await signIn(page);
  const link = await invite(page, "admin", ["Fjord & Leaf Tea"]);
  const { context, page: admin } = await accept(browser, link, ADMIN);
  await admin.goto("/settings");
  await expect(admin.getByLabel("Currency")).toHaveValue("EUR");
  await admin.getByLabel(/Monthly fixed costs/).fill("510");
  await admin.getByRole("button", { name: "Save settings" }).click();
  await expect(admin.getByText("Settings saved.")).toBeVisible();
  expect((await context.request.get("/api/v1/summary?range=30&store=1")).status()).toBe(403);
  expect((await context.request.get("/api/v1/attribution?range=30&store=1")).status()).toBe(403);
  expect((await context.request.get("/api/v1/attribution/journey?order=%231001&store=1")).status()).toBe(403);
  await admin.goto("/team");
  await expect(admin).toHaveURL(/\/$/);
  // The owner sees the change in the audit log, with who did it.
  await page.goto("/team");
  const log = page.getByRole("table", { name: "Audit log" });
  await expect(log).toContainText("settings.costs");
  await expect(log).toContainText(ADMIN.name);
  await expect(log).toContainText("invite.accepted");
  await context.close();
});

test("two-factor sign-in: set up with an authenticator code, then required at sign-in; recovery codes work once", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const page = await context.newPage();
  await signIn(page, ADMIN.email, ADMIN.password);
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const secret = (await page.getByLabel("Setup key").getAttribute("data-secret"))!;
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await page.getByLabel("Code from the app").fill("000000");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText(/That code is not correct/)).toBeVisible();
  const step = totpStep();
  await page.getByLabel("Code from the app").fill(totpCode(secret, step));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByTestId("recovery-codes")).toBeVisible();
  const codes = (await page.getByTestId("recovery-codes").locator("li").allInnerTexts()).map((c) => c.trim());
  expect(codes).toHaveLength(10);
  await page.screenshot({ path: path.join(SHOTS, "account-2fa-codes.png"), fullPage: true });

  // Sign out, sign in: the password alone is not enough any more.
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\/verify$/);
  expect((await context.request.get("/api/export/daily?range=7")).status()).toBe(401);
  await page.getByLabel("Authentication code").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText(/That code is not correct/)).toBeVisible();
  // The code used to turn it on cannot be used again; the next step's code works.
  await page.getByLabel("Authentication code").fill(totpCode(secret, step + 1));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  // A recovery code works once.
  for (const expectOk of [true, false]) {
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Authentication code").fill(codes[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    if (expectOk) await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    else await expect(page.getByText(/That code is not correct/)).toBeVisible();
  }
  await context.close();
});

test("sign out everywhere ends every session of the account, copied cookies included", async ({ browser }) => {
  const a = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const b = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const pa = await a.newPage();
  const pb = await b.newPage();
  await signIn(pa, ANALYST.email, ANALYST.password);
  await signIn(pb, ANALYST.email, ANALYST.password);
  const thief = await browser.newContext({ baseURL: AUTH_BASE_URL });
  await thief.addCookies(await a.cookies());
  expect((await thief.request.get("/api/export/daily?range=7")).status()).toBe(200);
  await pb.goto("/account");
  await expect(pb.getByRole("table", { name: "Active sessions" })).toContainText("This browser");
  await pb.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(pb).toHaveURL(/\/login$/);
  for (const ctx of [a, b, thief]) expect((await ctx.request.get("/api/export/daily?range=7")).status()).toBe(401);
  for (const ctx of [a, b, thief]) await ctx.close();
});

test("wrong passwords are slowed down per account and address; the right one still works", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const page = await context.newPage();
  const attempt = async (password: string) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ANALYST.email);
    await page.getByLabel("Password").fill(password);
    const started = Date.now();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("That email and password do not match an account.").or(page.getByRole("heading", { level: 1, name: "Overview" }))).toBeVisible({
      timeout: 30_000,
    });
    return Date.now() - started;
  };
  for (let i = 0; i < 4; i++) await attempt("wrong-password-x");
  // The fifth wrong try in a row waits at least two seconds (1 s, then doubling).
  expect(await attempt("wrong-password-x")).toBeGreaterThan(1800);
  await attempt(ANALYST.password);
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await context.close();
});

test("removing a member signs them out and the owner's recovery path works with ADMIN_PASSWORD", async ({ page, browser }) => {
  const victim = await browser.newContext({ baseURL: AUTH_BASE_URL });
  await signIn(await victim.newPage(), ANALYST.email, ANALYST.password);
  await signIn(page);
  await page.goto("/team");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("row", { name: new RegExp(ANALYST.name) }).getByRole("button", { name: "Remove" }).click();
  // The row goes away with its button once the page refreshes.
  await expect(page.getByRole("row", { name: new RegExp(ANALYST.name) })).toHaveCount(0);
  expect((await victim.request.get("/api/export/daily?range=7")).status()).toBe(401);
  await victim.close();

  // Recovery: a wrong ADMIN_PASSWORD is refused; the right one resets the owner (here to the same password, so other tests keep working).
  const other = await browser.newContext({ baseURL: AUTH_BASE_URL });
  const p = await other.newPage();
  await p.goto("/login");
  await p.getByRole("link", { name: "Recover with ADMIN_PASSWORD" }).click();
  await p.getByLabel("Owner's email").fill(OWNER_EMAIL);
  await p.getByLabel("ADMIN_PASSWORD").fill("not-the-admin-password");
  await p.getByLabel("New password", { exact: true }).fill(AUTH_PASSWORD);
  await p.getByLabel("Repeat the new password").fill(AUTH_PASSWORD);
  await p.getByRole("button", { name: "Reset the owner's password" }).click();
  await expect(p.getByText("The admin password or the owner's email is not correct.")).toBeVisible();
  // The form is cleared after a submit.
  await p.getByLabel("Owner's email").fill(OWNER_EMAIL);
  await p.getByLabel("ADMIN_PASSWORD").fill(AUTH_PASSWORD);
  await p.getByLabel("New password", { exact: true }).fill(AUTH_PASSWORD);
  await p.getByLabel("Repeat the new password").fill(AUTH_PASSWORD);
  await p.getByRole("button", { name: "Reset the owner's password" }).click();
  await expect(p).toHaveURL(/\/login\?recovered=1$/);
  // Every owner session ended.
  expect((await page.request.get("/api/export/daily?range=7")).status()).toBe(401);
  await signIn(p);
  await p.goto("/team");
  await expect(p.getByRole("table", { name: "Audit log" })).toContainText("owner.recovered");
  await other.close();
});

/** Screenshots of the new pages for review, in every theme and mode, wide and at 390 px. */
for (const theme of ["till", "halo", "meter"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`team, account and invite pages look right in ${theme} ${mode}`, async ({ browser }) => {
      const context = await browser.newContext({ baseURL: AUTH_BASE_URL, colorScheme: mode });
      await context.addCookies([
        { name: "openmargin-theme", value: theme, url: AUTH_BASE_URL },
        { name: "openmargin-mode", value: mode, url: AUTH_BASE_URL },
      ]);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await signIn(page);
      for (const [name, url, heading] of [
        ["team", "/team", "Team & audit log"],
        ["account", "/account", "Your account"],
      ] as const) {
        await page.goto(url, { waitUntil: "networkidle" });
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}.png`), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-${name}-390.png`), fullPage: true });
        await page.setViewportSize({ width: 1440, height: 900 });
      }
      const link = await invite(page, "analyst", ["Northbound Coffee Gear"]);
      const guest = await browser.newContext({ baseURL: AUTH_BASE_URL, colorScheme: mode, viewport: { width: 390, height: 844 } });
      await guest.addCookies([
        { name: "openmargin-theme", value: theme, url: AUTH_BASE_URL },
        { name: "openmargin-mode", value: mode, url: AUTH_BASE_URL },
      ]);
      const g = await guest.newPage();
      await g.goto(link, { waitUntil: "networkidle" });
      await expect(g.getByRole("button", { name: "Create account" })).toBeVisible();
      await g.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-invite-390.png`), fullPage: true });
      await g.goto("/login", { waitUntil: "networkidle" });
      await g.screenshot({ path: path.join(SHOTS, `${theme}-${mode}-login-390.png`), fullPage: true });
      expect(errors).toEqual([]);
      await guest.close();
      await context.close();
    });
  }
}
