import { PGlite } from "@electric-sql/pglite";
import { and, count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { MAX_PIXEL_BODY } from "@/lib/pixel/event";
import { clearRefusedOrigins, handlePixelRequest, pixelLimits, refusedOrigins, requestShopOrigin, type IngestRequest, type PixelLimits } from "@/lib/pixel/ingest";
import { deleteStoreData, eraseCustomer, pruneOldData, prunePixelEvents } from "@/lib/privacy";
import { getPseudonymKey, pseudonymiseCustomerId } from "@/lib/pseudonym";

const KEY_A = `omp_${"A".repeat(32)}`;
const KEY_B = `omp_${"B".repeat(32)}`;
const SHOP_A = "https://coffee.example";
const SHOP_B = "https://tea.example";
const NOW = new Date("2026-12-03T12:00:00Z");

let db: Db;

const event = (over: Record<string, unknown> = {}) => ({
  v: 1,
  id: `e-${Math.random().toString(36).slice(2)}`,
  n: "page_viewed",
  t: NOW.getTime(),
  vid: "visitor0123456789",
  u: `${SHOP_A}/products/grinder?utm_source=facebook&utm_medium=paid`,
  ...over,
});

function req(over: Partial<IngestRequest> & { json?: unknown; raw?: string } = {}): IngestRequest {
  const body = over.raw ?? JSON.stringify(over.json ?? event());
  return {
    method: "POST",
    key: KEY_A,
    origin: SHOP_A,
    referer: `${SHOP_A}/`,
    address: "203.0.113.7",
    userAgent: "Mozilla/5.0 test",
    contentLength: Buffer.byteLength(body),
    readBody: async (max) => (Buffer.byteLength(body) > max ? null : body),
    ...over,
  };
}

let limits: PixelLimits;
const send = (r: IngestRequest, opts: { demo?: boolean } = {}) => handlePixelRequest(db, r, limits, { now: NOW, ...opts });
const stored = async (storeId: number) => Number((await db.select({ n: count() }).from(schema.pixelEvents).where(eq(schema.pixelEvents.storeId, storeId)))[0]!.n);

beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  // Migration 0005 already made store 1.
  await db.insert(schema.stores).values({ id: 2, name: "Tea" }).onConflictDoNothing();
  await db.insert(schema.pixelSettings).values([
    { storeId: 1, ingestKey: KEY_A, allowedOrigins: [SHOP_A, "https://coffee.myshopify.com"] },
    { storeId: 2, ingestKey: KEY_B, allowedOrigins: [SHOP_B] },
  ]);
});

beforeEach(async () => {
  limits = pixelLimits(1000, 10_000);
  await db.delete(schema.pixelEvents);
  clearRefusedOrigins(1);
});

describe("POST /api/pixel: accepted events", () => {
  it("stores a valid event for the key's store, with CORS for the shop and no data in the answer", async () => {
    const res = await send(req());
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(res.headers["Access-Control-Allow-Origin"]).toBe(SHOP_A);
    expect(await stored(1)).toBe(1);
    expect(await stored(2)).toBe(0);
    const [row] = await db.select().from(schema.pixelEvents);
    expect(row).toMatchObject({ storeId: 1, name: "page_viewed", host: "coffee.example", path: "/products/grinder", utmSource: "facebook", userAgent: "Mozilla/5.0 test" });
    const [cfg] = await db.select().from(schema.pixelSettings).where(eq(schema.pixelSettings.storeId, 1));
    expect(cfg!.lastEventAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("accepts `Origin: null` with no Referer when the event's page is an allowed shop (Shopify's sandbox may send no Referer)", async () => {
    const ok = await send(req({ origin: "null", referer: null }));
    expect(ok.status).toBe(204);
    expect(ok.headers["Access-Control-Allow-Origin"]).toBe("null");
    expect(await stored(1)).toBe(1);
    const evil = await send(req({ origin: "null", referer: null, json: event({ u: "https://evil.example/x" }) }));
    expect(evil.status).toBe(403);
    expect(refusedOrigins(1).map((r) => r.origin)).toContain("https://evil.example");
    expect((await send(req({ origin: "null", referer: null, raw: "{broken" }))).status).toBe(403);
  });

  it("accepts the sandboxed pixel's `Origin: null` when its Referer is an allowed shop, and answers with ACAO null", async () => {
    const res = await send(req({ origin: "null", referer: "https://coffee.myshopify.com/wpm@abc/custom/web-pixel-1/sandbox/modern/" }));
    expect(res.status).toBe(204);
    expect(res.headers["Access-Control-Allow-Origin"]).toBe("null");
    expect(requestShopOrigin("null", null)).toEqual({ origin: null, sandboxed: true });
  });

  it("stores a retried delivery once", async () => {
    const e = event({ id: "same-id" });
    await send(req({ json: e }));
    await send(req({ json: e }));
    expect(await stored(1)).toBe(1);
  });

  it("answers a preflight for allowed origins", async () => {
    const res = await send(req({ method: "OPTIONS", raw: "" }));
    expect(res.status).toBe(204);
    expect(res.headers["Access-Control-Allow-Methods"]).toContain("POST");
    expect(await stored(1)).toBe(0);
  });

  it("never stores an IP address, email or the query string", async () => {
    await send(
      req({
        address: "198.51.100.23",
        json: event({ u: `${SHOP_A}/?email=me@mail.com&utm_source=klaviyo&utm_campaign=me@mail.com`, r: "https://mail.google.com/mail/u/0/#inbox/abc", email: "me@mail.com", phone: "+15550100" }),
      }),
    );
    const rows = await db.select().from(schema.pixelEvents);
    const dump = JSON.stringify(rows);
    for (const s of ["198.51.100.23", "me@mail.com", "+15550100", "#inbox", "visitor0123456789"]) expect(dump).not.toContain(s);
    expect(rows[0]).toMatchObject({ utmSource: "klaviyo", utmCampaign: null, referrerHost: "mail.google.com", path: "/" });
  });
});

describe("POST /api/pixel: refused requests", () => {
  it("bad, malformed or missing key → 401 and nothing stored", async () => {
    for (const key of [null, "", "omp_short", `omp_${"Z".repeat(32)}`, `om_${"A".repeat(32)}`, `${KEY_A}' or 1=1`]) {
      const res = await send(req({ key }));
      expect(res.status, String(key)).toBe(401);
    }
    expect(await stored(1)).toBe(0);
  });

  it("wrong origin → 403, the origin is noted for the setup page, nothing stored", async () => {
    for (const r of [
      req({ origin: "https://evil.example" }),
      req({ origin: "http://coffee.example" }),
      req({ origin: "https://coffee.example.evil.example" }),
      req({ origin: null, referer: null }),
      req({ origin: "null", referer: "https://evil.example/x" }),
      req({ origin: SHOP_B }),
    ]) {
      expect((await send(r)).status).toBe(403);
    }
    expect(await stored(1)).toBe(0);
    expect(refusedOrigins(1).map((r) => r.origin)).toContain("https://evil.example");
  });

  it("oversize body → 413, whether announced or not", async () => {
    const big = JSON.stringify(event({ u: `${SHOP_A}/?x=${"a".repeat(MAX_PIXEL_BODY)}` }));
    expect((await send(req({ raw: big }))).status).toBe(413);
    expect((await send(req({ raw: big, contentLength: null }))).status).toBe(413);
    expect((await send(req({ raw: big, contentLength: 10 }))).status).toBe(413);
    expect(await stored(1)).toBe(0);
  });

  it("invalid JSON or event → 400", async () => {
    expect((await send(req({ raw: "{not json" }))).status).toBe(400);
    expect((await send(req({ json: event({ n: "purchase" }) }))).status).toBe(400);
    expect((await send(req({ json: event({ vid: "x" }) }))).status).toBe(400);
    expect((await send(req({ json: event({ u: "javascript:alert(1)" }) }))).status).toBe(400);
    expect((await send(req({ json: [event()] }))).status).toBe(400);
    expect(await stored(1)).toBe(0);
  });

  it("a flood from one address is cut off with 429 and Retry-After; other addresses still get through", async () => {
    limits = pixelLimits(5, 10_000);
    const statuses = [];
    for (let i = 0; i < 8; i++) statuses.push((await send(req())).status);
    expect(statuses).toEqual([204, 204, 204, 204, 204, 429, 429, 429]);
    const blocked = await send(req());
    expect(blocked.headers["Retry-After"]).toMatch(/^\d+$/);
    expect((await send(req({ address: "203.0.113.8" }))).status).toBe(204);
    // Bad keys count too, so keys cannot be guessed without limit.
    limits = pixelLimits(2, 10_000);
    for (let i = 0; i < 2; i++) await send(req({ key: `omp_${"Q".repeat(32)}`, address: "192.0.2.9" }));
    expect((await send(req({ address: "192.0.2.9" }))).status).toBe(429);
  });

  it("a flood into one store is capped across addresses without touching the other store", async () => {
    limits = pixelLimits(1000, 3);
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await send(req({ address: `198.51.100.${i}` }))).status);
    expect(statuses).toEqual([204, 204, 204, 429, 429]);
    const tea = await send(req({ key: KEY_B, origin: SHOP_B, json: event({ u: `${SHOP_B}/` }) }));
    expect(tea.status).toBe(204);
    expect(await stored(1)).toBe(3);
    expect(await stored(2)).toBe(1);
  });

  it("one visitor id is capped per minute; other visitors of the store still get through", async () => {
    limits = pixelLimits(1000, 10_000, undefined, 3);
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await send(req({ address: `198.51.100.${i}` }))).status);
    expect(statuses).toEqual([204, 204, 204, 429, 429]);
    expect((await send(req({ json: event({ vid: "othervisitor987654" }) }))).status).toBe(204);
    expect(await stored(1)).toBe(4);
  });

  it("caps the events stored per store per day, counting what is already in the database", async () => {
    limits = pixelLimits(1000, 10_000, undefined, 1000, 3);
    expect((await send(req())).status).toBe(204);
    // A restart: new limits, but today's two stored events still count.
    expect((await send(req())).status).toBe(204);
    limits = pixelLimits(1000, 10_000, undefined, 1000, 3);
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await send(req())).status);
    expect(statuses).toEqual([204, 429, 429]);
    expect(limits.daily.hit.get(1)).toBe("2026-12-03");
    expect(await stored(1)).toBe(3);
    // The next day starts again.
    const tomorrow = new Date(NOW.getTime() + 86_400_000);
    expect((await handlePixelRequest(db, req({ json: event({ t: tomorrow.getTime() }) }), limits, { now: tomorrow })).status).toBe(204);
  });

  it("prunes pixel events past the pixel retention, without DATA_RETENTION_DAYS", async () => {
    await send(req());
    const old = new Date(NOW.getTime() - 500 * 86_400_000);
    await db.insert(schema.pixelEvents).values({ storeId: 1, eventId: "old-1", name: "page_viewed", at: old, receivedAt: old, visitor: "v-old" });
    expect(await stored(1)).toBe(2);
    expect(await prunePixelEvents(db, 400, NOW)).toEqual({ pixelEvents: 1 });
    expect(await stored(1)).toBe(1);
  });

  it("the public demo stores nothing", async () => {
    expect((await send(req(), { demo: true })).status).toBe(403);
    expect(await stored(1)).toBe(0);
  });

  it("only POST and OPTIONS", async () => {
    expect((await send(req({ method: "GET" }))).status).toBe(405);
  });
});

describe("store isolation", () => {
  it("a key writes only into its own store, even with the other store's origin or event ids", async () => {
    await send(req({ json: event({ id: "shared" }) }));
    await send(req({ key: KEY_B, origin: SHOP_B, json: event({ id: "shared", u: `${SHOP_B}/` }) }));
    // Store B's key from store A's shop is refused.
    expect((await send(req({ key: KEY_B, origin: SHOP_A }))).status).toBe(403);
    const rows = await db.select({ storeId: schema.pixelEvents.storeId, host: schema.pixelEvents.host, visitor: schema.pixelEvents.visitor }).from(schema.pixelEvents);
    expect(rows.map((r) => `${r.storeId}:${r.host}`).sort()).toEqual(["1:coffee.example", "2:tea.example"]);
    // The same visitor id hashes differently per store, so stores cannot be joined.
    expect(rows[0]!.visitor).not.toBe(rows[1]!.visitor);
  });

  it("deleting one store's data leaves the other's pixel events, and retention prunes old events", async () => {
    await send(req());
    await send(req({ key: KEY_B, origin: SHOP_B, json: event({ u: `${SHOP_B}/` }) }));
    await send(req({ json: event({ t: NOW.getTime() - 3_600_000 }) }));
    await deleteStoreData(db, 1, { everything: false });
    expect(await stored(1)).toBe(0);
    expect(await stored(2)).toBe(1);
    await db.update(schema.pixelEvents).set({ at: new Date(NOW.getTime() - 40 * 86_400_000) }).where(and(eq(schema.pixelEvents.storeId, 2)));
    await pruneOldData(db, 30, NOW);
    expect(await stored(2)).toBe(0);
    // Settings (and the key) stay unless everything is deleted.
    expect((await db.select().from(schema.pixelSettings)).length).toBe(2);
  });

  it("erasing a customer deletes the pixel journey of the browser that placed their orders", async () => {
    const key = await getPseudonymKey(db, 1);
    const cust = pseudonymiseCustomerId("gid://shopify/Customer/42", key);
    const t = new Date(NOW.getTime() - 3_600_000);
    await db.insert(schema.orders).values({ storeId: 1, id: "gid://shopify/Order/900", name: "#900", createdAt: t, updatedAt: t, currency: "USD", customerId: cust, grossSales: 10, totalPrice: 10 });
    const visit = event({ vid: "buyer0123456789", cid: "client-1" });
    await send(req({ json: visit }));
    await send(req({ json: event({ vid: "buyer0123456789", n: "checkout_completed", o: "900" }) }));
    await send(req({ json: event({ vid: "otherdevice0001", cid: "client-1" }) }));
    await send(req({ json: event({ vid: "stranger0000001" }) }));
    expect(await stored(1)).toBe(4);
    const res = await eraseCustomer(db, 1, "42");
    expect(res).toMatchObject({ found: true, orders: 1 });
    expect(await stored(1)).toBe(1);
    await db.delete(schema.orders);
  });
});
