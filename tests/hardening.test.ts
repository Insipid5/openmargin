import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.APP_SECRET = "unit-test-app-secret-0123456789abcdefghij";

import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { parseCostOverrides } from "@/lib/cost-overrides";
import { decryptWithAny, encrypt, signSession, verifySession } from "@/lib/crypto";
import { csvCell } from "@/lib/csv";
import { llmPolicy, validateLlmBaseUrl } from "@/lib/llm";
import { handleMcpBody, MAX_BATCH, ToolInputError, type McpTool } from "@/lib/mcp/protocol";
import { parseInsightsPage, safeNextUrl } from "@/lib/meta/parse";
import { deleteStoreData, eraseCustomer, pruneOldData } from "@/lib/privacy";
import { getPseudonymKey, pseudonymiseCustomerId, pseudonymiseOrders, pseudonymiseStoredCustomers, shopifyCustomerGid } from "@/lib/pseudonym";
import { RateLimiter } from "@/lib/rate-limit";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security-headers";
import { parseOrdersPage } from "@/lib/shopify/parse";
import { saveOrders } from "@/lib/sync";
import ordersPage1 from "./fixtures/shopify-orders-page1.json";

describe("settings form: gateway and shipping names from the request", () => {
  it("never writes to Object.prototype", () => {
    expect(() =>
      parseCostOverrides([
        ["gateway[__proto__][percent]", "5"],
        ["gateway[__proto__][fixed]", "1"],
      ]),
    ).toThrow();
    expect(() => parseCostOverrides([["shipping[constructor]", "3"]])).toThrow();
    expect(({} as Record<string, unknown>).percent).toBeUndefined();
    expect(({} as Record<string, unknown>).fixed).toBeUndefined();
  });

  it("reads overrides, fills a missing half with 0 and skips blanks", () => {
    const out = parseCostOverrides([
      ["currency", "USD"],
      ["gateway[paypal][percent]", "3.49"],
      ["gateway[paypal][fixed]", ""],
      ["gateway[toString][fixed]", "0.2"],
      ["shipping[Standard]", "4.8"],
      ["shipping[Express]", " "],
    ]);
    expect(out.gatewayFees).toEqual({ paypal: { percent: 3.49, fixed: 0 }, toString: { percent: 0, fixed: 0.2 } });
    expect(out.shippingRates).toEqual({ Standard: 4.8 });
  });
});

describe("APP_SECRET rotation", () => {
  it("decrypts with a previous secret and fails closed with none that fit", () => {
    const stored = encrypt("shpat_live", "old-secret-old-secret-old-secret-1234");
    expect(decryptWithAny(stored, ["new-secret-new-secret-new-secret-1234", "old-secret-old-secret-old-secret-1234"])).toBe("shpat_live");
    expect(() => decryptWithAny(stored, ["new-secret-new-secret-new-secret-1234"])).toThrow();
    expect(() => decryptWithAny(stored, [])).toThrow();
  });
});

describe("signed values", () => {
  it("an expired or re-signed value is refused", () => {
    const secret = "s".repeat(40);
    const value = signSession(Date.now() + 60_000, secret);
    expect(verifySession(value, secret)).toBe(true);
    expect(verifySession(value, "t".repeat(40))).toBe(false);
    expect(verifySession(signSession(Date.now() - 1, secret), secret)).toBe(false);
  });
});

describe("security headers", () => {
  it("production responses carry HSTS and a locked-down policy", () => {
    const h = Object.fromEntries(securityHeaders(false).map((x) => [x.key, x.value]));
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=31536000/);
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
    const csp = contentSecurityPolicy(false);
    expect(csp).not.toContain("unsafe-eval");
    for (const part of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "connect-src 'self'"]) expect(csp).toContain(part);
    expect(securityHeaders(true).some((x) => x.key === "Strict-Transport-Security")).toBe(false);
  });
});

describe("API rate limit", () => {
  it("refuses a client over the limit until the window ends, without touching others", () => {
    let now = 0;
    const limiter = new RateLimiter(3, 60_000, () => now);
    expect([1, 2, 3].map(() => limiter.take("a").ok)).toEqual([true, true, true]);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterSec: 60 });
    expect(limiter.take("b").ok).toBe(true);
    now = 59_000;
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterSec: 1 });
    now = 60_000;
    expect(limiter.take("a").ok).toBe(true);
  });
});

describe("Meta paging links", () => {
  it("only follows https links on graph.facebook.com (the token travels with them)", () => {
    expect(safeNextUrl("https://graph.facebook.com/v24.0/act_1/insights?after=abc")).toContain("after=abc");
    expect(safeNextUrl(undefined)).toBeNull();
    for (const bad of [
      "https://evil.example/v24.0/act_1/insights",
      "http://graph.facebook.com/x",
      "https://graph.facebook.com.evil.example/x",
      "https://user@graph.facebook.com/x",
      "https://graph.facebook.com:8443/x",
      "not a url",
    ]) {
      expect(() => safeNextUrl(bad), bad).toThrow();
    }
    expect(() => parseInsightsPage({ data: [], paging: { next: "https://169.254.169.254/latest" } })).toThrow();
  });
});

describe("hosted mode", () => {
  it("drops the private-network exception for Ollama", () => {
    expect(llmPolicy("ollama", false)).toEqual({ allowHttp: true, allowPrivate: true });
    expect(llmPolicy("ollama", true)).toEqual({});
    expect(validateLlmBaseUrl("ollama", "http://127.0.0.1:11434", false)).toBe("http://127.0.0.1:11434");
    for (const internal of ["http://127.0.0.1:11434", "https://10.0.0.5", "https://postgres.railway.internal", "https://169.254.169.254"]) {
      expect(() => validateLlmBaseUrl("ollama", internal, true), internal).toThrow();
    }
    expect(validateLlmBaseUrl("ollama", "https://ollama.example.com", true)).toBe("https://ollama.example.com");
  });
});

describe("MCP endpoint", () => {
  const tools: McpTool[] = [
    { name: "boom", title: "", description: "", inputSchema: { type: "object", properties: {} }, handler: async () => Promise.reject(new Error('relation "orders" does not exist at postgres://app:hunter2@db')) },
    { name: "bad_input", title: "", description: "", inputSchema: { type: "object", properties: {} }, handler: async () => Promise.reject(new ToolInputError("from must be YYYY-MM-DD")) },
  ];
  const info = { name: "t", version: "0" };
  const call = (name: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } });

  it("keeps internal errors out of the answer but returns input errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const internal = JSON.stringify(await handleMcpBody(call("boom"), tools, info));
    expect(internal).not.toContain("hunter2");
    expect(internal).not.toContain("relation");
    expect(JSON.stringify(await handleMcpBody(call("bad_input"), tools, info))).toContain("from must be YYYY-MM-DD");
    log.mockRestore();
  });

  it("refuses oversized batches", async () => {
    const batch = Array.from({ length: MAX_BATCH + 1 }, () => ({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(JSON.stringify(await handleMcpBody(batch, tools, info))).toContain("Batch too large");
    expect(await handleMcpBody(batch.slice(0, MAX_BATCH), tools, info)).toHaveLength(MAX_BATCH);
  });
});

describe("CSV export", () => {
  it("neutralises cells a spreadsheet would run as a formula", () => {
    for (const cell of ["=cmd|' /C calc'!A0", "+1+1", "-2+3", "@SUM(A1)", "\t=1"]) expect(csvCell(cell).replace(/^"/, "")[0], cell).toBe("'");
  });
});

describe("customer pseudonyms and deletion (PGlite)", () => {
  let db: Db;
  const total = async (table: typeof schema.orders | typeof schema.customers | typeof schema.orderLines | typeof schema.adInsights | typeof schema.connections | typeof schema.settings) =>
    (await db.select({ n: count() }).from(table))[0]!.n;

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: "./drizzle" });
    db = pg as unknown as Db;
  });

  beforeEach(async () => {
    await deleteStoreData(db, 1, { everything: false });
  });

  it("hashes are stable per install, differ between installs and reveal no ID", () => {
    const a = pseudonymiseCustomerId("gid://shopify/Customer/7001", "k1");
    expect(a).toMatch(/^c_[0-9a-f]{32}$/);
    expect(a).toBe(pseudonymiseCustomerId("gid://shopify/Customer/7001", "k1"));
    expect(a).not.toBe(pseudonymiseCustomerId("gid://shopify/Customer/7001", "k2"));
    expect(a).not.toContain("7001");
    expect(pseudonymiseCustomerId(a, "k1")).toBe(a);
    expect(shopifyCustomerGid(" 7001 ")).toBe("gid://shopify/Customer/7001");
    expect(shopifyCustomerGid("gid://shopify/Customer/7001")).toBe("gid://shopify/Customer/7001");
    expect(shopifyCustomerGid("7001; drop table orders")).toBeNull();
  });

  it("synced orders are stored without any Shopify customer ID", async () => {
    const secret = await getPseudonymKey(db, 1);
    expect(await getPseudonymKey(db, 1)).toBe(secret);
    expect(await getPseudonymKey(db, 2)).not.toBe(secret);
    const [stored] = await db.select({ v: schema.settings.pseudonymKey }).from(schema.settings).where(eq(schema.settings.id, 1));
    expect(stored!.v).toMatch(/^v1\./);
    expect(stored!.v).not.toContain(secret);

    const { orders } = parseOrdersPage(ordersPage1);
    await saveOrders(db, 1, pseudonymiseOrders(orders, secret));
    const rows = await db.select({ customerId: schema.orders.customerId }).from(schema.orders);
    const customers = await db.select().from(schema.customers);
    expect(rows.length).toBe(2);
    for (const r of rows) if (r.customerId) expect(r.customerId).toMatch(/^c_[0-9a-f]{32}$/);
    expect(customers.length).toBeGreaterThan(0);
    for (const c of customers) expect(c.id).toMatch(/^c_[0-9a-f]{32}$/);
  });

  it("upgrades rows synced before pseudonyms existed, keeping orders linked", async () => {
    const { orders } = parseOrdersPage(ordersPage1);
    await saveOrders(db, 1, orders);
    const rawId = orders.find((o) => o.customer)!.customer!.id;
    expect(rawId).toMatch(/^gid:\/\/shopify\/Customer\//);
    const before = await total(schema.customers);

    expect(await pseudonymiseStoredCustomers(db, 2)).toBe(0);
    expect(await pseudonymiseStoredCustomers(db, 1)).toBe(before);
    expect(await pseudonymiseStoredCustomers(db, 1)).toBe(0);
    expect(await total(schema.customers)).toBe(before);
    const expected = pseudonymiseCustomerId(rawId, await getPseudonymKey(db, 1));
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, expected))).length).toBe(1);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.customerId, expected))).length).toBeGreaterThan(0);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.customerId, rawId))).length).toBe(0);
  });

  it("erases one customer on request: record gone, orders unlinked", async () => {
    const secret = await getPseudonymKey(db, 1);
    const { orders } = parseOrdersPage(ordersPage1);
    const rawId = orders.find((o) => o.customer)!.customer!.id;
    await saveOrders(db, 1, pseudonymiseOrders(orders, secret));

    expect(await eraseCustomer(db, 1, "not-an-id")).toBeNull();
    expect(await eraseCustomer(db, 1, "999999999")).toEqual({ orders: 0, found: false });
    // Another store has its own pseudonym key: the same Shopify ID matches nothing there.
    expect(await eraseCustomer(db, 2, rawId.split("/").pop()!)).toEqual({ orders: 0, found: false });
    const result = await eraseCustomer(db, 1, rawId.split("/").pop()!);
    expect(result!.found).toBe(true);
    expect(result!.orders).toBeGreaterThan(0);
    const pseudonym = pseudonymiseCustomerId(rawId, secret);
    expect((await db.select().from(schema.customers).where(eq(schema.customers.id, pseudonym))).length).toBe(0);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.customerId, pseudonym))).length).toBe(0);
    expect(await total(schema.orders)).toBe(2);
  });

  it("retention removes old orders with their lines, and customers left without orders", async () => {
    const { orders } = parseOrdersPage(ordersPage1);
    await saveOrders(db, 1, orders);
    await db.insert(schema.adInsights).values({ storeId: 1, date: "2020-01-01", adId: "1", adName: "a", adsetId: "1", adsetName: "a", campaignId: "1", campaignName: "a" });
    const newest = Math.max(...orders.map((o) => o.order.createdAt.getTime()));
    // A three-year cutoff keeps the orders and drops except the 2020 ad row.
    const kept = await pruneOldData(db, 365 * 3, new Date(newest));
    expect(kept).toEqual({ orders: 0, adRows: 1 });
    expect(await total(schema.orders)).toBe(2);
    // A cutoff after the newest order removes all of it.
    const pruned = await pruneOldData(db, 1, new Date(newest + 3 * 86_400_000));
    expect(pruned.orders).toBe(2);
    expect(await total(schema.orders)).toBe(0);
    expect(await total(schema.orderLines)).toBe(0);
    expect(await total(schema.customers)).toBe(0);
  });

  it("deleting data keeps the connection; deleting everything leaves nothing of that store, and other stores keep theirs", async () => {
    const { orders } = parseOrdersPage(ordersPage1);
    await saveOrders(db, 1, orders);
    await saveOrders(db, 2, orders);
    await db.insert(schema.connections).values({ storeId: 1, provider: "shopify", account: "x.myshopify.com", encryptedToken: "v1.a.b.c", cursor: "2026-01-01T00:00:00.000Z" }).onConflictDoNothing();
    await db.insert(schema.connections).values({ storeId: 2, provider: "shopify", account: "y.myshopify.com", encryptedToken: "v1.a.b.c", cursor: "2026-01-01T00:00:00.000Z" }).onConflictDoNothing();
    await deleteStoreData(db, 1, { everything: false });
    expect(await total(schema.orders)).toBe(2);
    const [conn] = await db.select().from(schema.connections).where(eq(schema.connections.storeId, 1));
    expect(conn).toMatchObject({ account: "x.myshopify.com", cursor: null });
    await deleteStoreData(db, 1, { everything: true });
    expect((await db.select().from(schema.connections)).map((c) => c.account)).toEqual(["y.myshopify.com"]);
    expect((await db.select().from(schema.settings).where(eq(schema.settings.id, 1))).length).toBe(0);
    await deleteStoreData(db, 2, { everything: true });
    expect(await total(schema.orders)).toBe(0);
    expect(await total(schema.customers)).toBe(0);
    expect(await total(schema.connections)).toBe(0);
  });
});
