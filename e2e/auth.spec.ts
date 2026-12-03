import { expect, test } from "@playwright/test";
import { AUTH_BASE_URL, AUTH_PASSWORD } from "../playwright.config";
import { OWNER_EMAIL, signIn } from "./helpers";

/**
 * A password-protected install with real store data. Nothing may be readable
 * without a session: not full pages, not RSC payloads that skip the layout, not the API.
 */
test.use({ baseURL: AUTH_BASE_URL });

type Segment = string | [string, string, string];

const PAGES: { path: string; segments: Segment[] }[] = [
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
  { path: "/stores", segments: ["stores"] },
  { path: "/team", segments: ["team"] },
  { path: "/account", segments: ["account"] },
  { path: "/?view=all", segments: [] },
];

/** Store data that appears on the pages above when signed in. */
const SECRETS = [
  "Prospecting | Broad | Creators",
  "Cold Brew Kit",
  "shopify_payments",
  "Demo data generated",
  "America/New_York",
  "FLT-100",
  "TikTok Ads (manual)",
  "hooks.slack.com",
  "Google Sheets (demo)",
  "#1001",
];

/** An RSC request whose router-state header claims the (app) layout is already on screen. */
function rscHeaders(segments: Segment[]) {
  let tree: unknown = ["__PAGE__", {}];
  // Next 16's router state: a dynamic segment is [name, value, type, staticSiblings]; no root-layout flag.
  for (const s of [...segments].reverse()) tree = [typeof s === "string" ? s : [...s, null], { children: tree }];
  const state = ["", { children: ["(app)", { children: tree }] }, null, null];
  return { RSC: "1", "Next-Router-State-Tree": encodeURIComponent(JSON.stringify(state)) };
}

for (const p of PAGES) {
  test(`unauthenticated ${p.path} redirects to login and leaks nothing`, async ({ request }) => {
    const res = await request.get(p.path, { maxRedirects: 0 });
    expect([303, 307, 308]).toContain(res.status());
    expect(res.headers()["location"]).toContain("/login");
    const body = await res.text();
    for (const s of SECRETS) expect(body).not.toContain(s);
  });

  test(`unauthenticated RSC request for ${p.path} returns no data`, async ({ request }) => {
    const res = await request.get(`${p.path}${p.path.includes("?") ? "&" : "?"}_rsc=e2e`, { headers: rscHeaders(p.segments), maxRedirects: 0 });
    // A 500 (for example a router state header the framework no longer accepts) would pass vacuously.
    expect(res.status(), `${p.path}`).toBeLessThan(500);
    const body = await res.text();
    for (const s of SECRETS) expect(body, `${p.path} leaked "${s}"`).not.toContain(s);
  });
}

const API_GETS = [
  "/api/v1/summary?range=30",
  "/api/v1/daily?range=7",
  "/api/v1/daily.csv?range=7",
  "/api/v1/products?range=30",
  "/api/v1/campaigns?range=30",
  "/api/v1/cohorts",
  "/api/v1/profit-change?range=30",
  "/api/v1/stores",
  "/api/v1/summary?range=30&store=2",
  "/api/export/cogs",
];

test("unauthenticated read-only API and MCP requests get 401 and no data", async ({ request }) => {
  for (const path of API_GETS) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(401);
    const body = await res.text();
    for (const s of [...SECRETS, "netProfit", "Net profit", "variant_id"]) expect(body, `${path} leaked "${s}"`).not.toContain(s);
  }
  const forged = await request.get("/api/v1/daily.csv?range=7&token=om_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  expect(forged.status()).toBe(401);
  const mcp = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_profit_summary", arguments: {} } } });
  expect(mcp.status()).toBe(401);
  expect(await mcp.text()).not.toContain("netProfit");
  const bearer = await request.post("/api/mcp", { headers: { Authorization: "Bearer om_not-a-real-token-but-long-enough-to-look-like-one-xx" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(bearer.status()).toBe(401);
});

test("unauthenticated API requests get no data", async ({ request }) => {
  const csv = await request.get("/api/export/daily?range=30", { maxRedirects: 0 });
  expect(csv.status()).toBe(401);
  expect(await csv.text()).not.toContain("Net profit");
  const cron = await request.post("/api/cron/sync");
  expect([401, 503]).toContain(cron.status());
  const health = await request.get("/api/health");
  expect(await health.json()).toEqual({ ok: true });
});

test("a wrong password is rejected and the right one opens the dashboard", async ({ page }) => {
  await page.goto("/ads");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: /Sign in|Create owner/ }).click();
  await expect(page.getByText(/That email and password do not match an account\.|That is not the admin password\./)).toBeVisible();
  await page.getByLabel("Password").fill(AUTH_PASSWORD);
  await page.getByRole("button", { name: /Sign in|Create owner/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  // Control: with a session, the same crafted RSC request does return data,
  // so the unauthenticated checks above are testing something real.
  const res = await page.request.get("/ads?_rsc=e2e&range=30", { headers: rscHeaders(["ads"]) });
  expect(await res.text()).toContain("Prospecting | Broad | Creators");
});

test("responses carry security headers", async ({ request }) => {
  const res = await request.get("/login");
  const h = res.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["strict-transport-security"]).toContain("max-age=31536000");
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
  const csv = await request.get("/api/v1/daily.csv?range=7");
  expect(csv.headers()["cache-control"]).toContain("no-store");
});

test("signing out invalidates the session cookie, not just the browser's copy", async ({ page, browser }) => {
  await signIn(page);
  // A copy of the cookie, as an attacker who stole it would hold.
  const stolen = await page.context().cookies();
  const thief = await browser.newContext({ baseURL: AUTH_BASE_URL });
  await thief.addCookies(stolen);
  expect((await thief.request.get("/api/export/daily?range=7")).status()).toBe(200);

  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await thief.request.get("/api/export/daily?range=7")).status()).toBe(401);
  const pageRes = await thief.request.get("/ads", { maxRedirects: 0 });
  expect([303, 307, 308]).toContain(pageRes.status());
  await thief.close();
});

test("the privacy tools need a session and the settings page offers them", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Erase customer" })).toBeEnabled();
  await page.getByLabel("Shopify customer ID").fill("123456789");
  await page.getByRole("button", { name: "Erase customer" }).click();
  await expect(page.getByText("Nothing is stored for that customer.")).toBeVisible();
  // Deleting needs the confirmation word.
  await page.getByLabel("Type DELETE to confirm").fill("delete please");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Type DELETE to confirm.")).toBeVisible();
});
