import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { markInterruptedRuns, type Db } from "@/db";
import * as schema from "@/db/schema";
import { parseShopifyCredentials, saveInsights, saveOrders, shopifySearch, syncMeta, syncShopify } from "@/lib/sync";
import { parseOrdersPage, parseRefundsResponse, type ParsedOrder } from "@/lib/shopify/parse";
import type { ShopifyClient } from "@/lib/shopify/client";
import type { MetaClient } from "@/lib/meta/client";
import refundsResponse from "./fixtures/shopify-refunds.json";
import { parseInsightsPage } from "@/lib/meta/parse";
import { generateDemoData } from "@/lib/demo/generate";
import ordersPage1 from "./fixtures/shopify-orders-page1.json";
import metaPage1 from "./fixtures/meta-insights-page1.json";

let db: Db;

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  db = pg as unknown as Db;
});

type Counted = typeof schema.orders | typeof schema.orderLines | typeof schema.refunds | typeof schema.adInsights | typeof schema.customers;
const total = async (table: Counted) => (await db.select({ n: count() }).from(table))[0]!.n;

function withRefunds(): ParsedOrder[] {
  const { orders } = parseOrdersPage(ordersPage1);
  for (const r of parseRefundsResponse(refundsResponse)) orders.find((o) => o.order.id === r.orderId)!.refunds.push(r);
  return orders;
}

describe("sync persistence (PGlite)", () => {
  it("upserts orders idempotently, replacing lines and refunds", async () => {
    const orders = withRefunds();
    await saveOrders(db, 1, orders);
    await saveOrders(db, 1, orders);
    expect(await total(schema.orders)).toBe(2);
    expect(await total(schema.orderLines)).toBe(3);
    expect(await total(schema.refunds)).toBe(2);
    expect(await total(schema.customers)).toBe(2);
    const [r] = await db.select().from(schema.refunds).where(eq(schema.refunds.id, "gid://shopify/Refund/8001"));
    expect(r).toMatchObject({ amount: 35.14, tax: 2.86 });
  });

  it("freezes COGS at the first sync: a line keeps the unit cost it was first synced with", async () => {
    await db.insert(schema.products).values({ storeId: 1, id: "gid://shopify/Product/301", title: "Cold Brew Kit" }).onConflictDoNothing();
    await db.insert(schema.variants).values({ storeId: 1, id: "gid://shopify/ProductVariant/401", productId: "gid://shopify/Product/301", title: "Matte Black", unitCost: 13.5 });
    await db.delete(schema.orderLines);
    await saveOrders(db, 1, withRefunds());
    const line = async () => (await db.select().from(schema.orderLines).where(eq(schema.orderLines.id, "gid://shopify/LineItem/9001")))[0]!;
    expect((await line()).unitCost).toBe(13.5);
    // The merchant changes the cost in Shopify; the order is synced again.
    await db.update(schema.variants).set({ unitCost: 20 }).where(eq(schema.variants.id, "gid://shopify/ProductVariant/401"));
    await saveOrders(db, 1, withRefunds());
    expect((await line()).unitCost).toBe(13.5);
  });

  it("keeps the earliest first-order date per customer", async () => {
    const { orders } = parseOrdersPage(ordersPage1);
    const later = orders.map((o) => (o.customer ? { ...o, customer: { ...o.customer, firstOrderAt: new Date("2027-01-01T00:00:00Z") } } : o));
    await saveOrders(db, 1, later);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, "gid://shopify/Customer/7002"));
    expect(c!.firstOrderAt!.toISOString()).toBe("2026-06-18T19:40:11.000Z");
  });

  it("upserts ad insights on (date, ad)", async () => {
    const { rows } = parseInsightsPage(metaPage1);
    await saveInsights(db, 1, rows);
    await saveInsights(db, 1, rows.map((r) => ({ ...r, spend: r.spend + 1 })));
    expect(await total(schema.adInsights)).toBe(2);
    const [row] = await db.select().from(schema.adInsights).where(eq(schema.adInsights.adId, "120210000001001"));
    expect(row!.spend).toBeCloseTo(183.44);
  });

  it("saves the Shopify cursor after every page so a failed first sync resumes", async () => {
    const pages = [withRefunds(), parseOrdersPage(ordersPage1).orders.map((o) => ({ ...o, order: { ...o.order, updatedAt: new Date("2026-11-20T00:00:00Z") } }))];
    const client = {
      async *variants() {},
      async *orders() {
        yield pages[0]!;
        throw new Error("network down");
      },
    } as unknown as ShopifyClient;
    const saved: (string | null)[] = [];
    const conn = { storeId: 1, provider: "shopify", account: "s.myshopify.com", encryptedToken: "", cursor: null, lastSyncedAt: null, createdAt: new Date(), currency: null, timezone: null, warning: null } as const;
    await expect(syncShopify(db, conn, async (_n, cursor) => void saved.push(cursor), client)).rejects.toThrow("network down");
    expect(saved.at(-1)).toBe("2026-11-10T09:00:00.000Z");
    expect(shopifySearch(saved.at(-1)!)).toBe("updated_at:>='2026-11-10T08:00:00.000Z'");
    expect(shopifySearch(null, Date.parse("2026-12-02T00:00:00Z"))).toBe("created_at:>='2025-12-02T00:00:00.000Z'");
  });

  it("reads Meta in 7-day windows, saving the last full day after each", async () => {
    const windows: [string, string][] = [];
    const client = {
      async *insights(from: string, to: string) {
        windows.push([from, to]);
        yield [];
      },
    } as unknown as MetaClient;
    const saved: (string | null)[] = [];
    const conn = { storeId: 1, provider: "meta", account: "act_1", encryptedToken: "", cursor: "2026-11-20", lastSyncedAt: null, createdAt: new Date(), currency: null, timezone: null, warning: null } as const;
    const res = await syncMeta(db, conn, async (_n, cursor) => void saved.push(cursor), client, "2026-12-02");
    expect(windows).toEqual([
      ["2026-11-17", "2026-11-23"],
      ["2026-11-24", "2026-11-30"],
      ["2026-12-01", "2026-12-02"],
    ]);
    expect(saved).toEqual(["2026-11-23", "2026-11-30", "2026-12-02"]);
    expect(res.cursor).toBe("2026-12-02");
  });

  it("marks runs left 'running' by a restart as interrupted, so the next sync is not blocked", async () => {
    const [run] = await db.insert(schema.syncRuns).values({ storeId: 1, provider: "shopify", status: "running" }).returning();
    const [done] = await db.insert(schema.syncRuns).values({ storeId: 1, provider: "meta", status: "success" }).returning();
    await markInterruptedRuns(db);
    const rows = await db.select().from(schema.syncRuns);
    const get = (id: number) => rows.find((r) => r.id === id)!;
    expect(get(run!.id)).toMatchObject({ status: "error" });
    expect(get(run!.id).message).toMatch(/Interrupted by a restart/);
    expect(get(run!.id).finishedAt).toBeInstanceOf(Date);
    expect(get(done!.id).status).toBe("success");
  });

  it("reads legacy and JSON credentials", () => {
    expect(parseShopifyCredentials("shpat_abc")).toEqual({ accessToken: "shpat_abc" });
    expect(parseShopifyCredentials('{"clientId":"a","clientSecret":"b"}')).toEqual({ clientId: "a", clientSecret: "b" });
  });
});

describe("demo generator", () => {
  it("is deterministic and looks like a real store", () => {
    const a = generateDemoData("2026-12-02");
    const b = generateDemoData("2026-12-02");
    expect(a.orders.length).toBe(b.orders.length);
    expect(a.orders[500]).toEqual(b.orders[500]);
    expect(a.products).toHaveLength(8);
    const campaigns = new Set(a.adInsights.map((r) => r.campaignId));
    expect(campaigns.size).toBeGreaterThanOrEqual(4);
    expect(campaigns.size).toBeLessThanOrEqual(6);
    expect(new Set(a.adInsights.map((r) => r.date)).size).toBe(180);
    const returningShare = (a.orders.length - a.customers.length) / a.orders.length;
    expect(returningShare).toBeGreaterThan(0.1);
    const refundShare = a.refunds.length / a.orders.length;
    expect(refundShare).toBeGreaterThan(0.01);
    expect(refundShare).toBeLessThan(0.1);
  });
});
