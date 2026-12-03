import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { classifyChannel, externalReferrer, type Channel } from "@/lib/attribution/channels";
import { pixelWarnings } from "@/lib/attribution/health";
import { allocateCents, modelWeights, MODELS, toCents } from "@/lib/attribution/models";
import { attributionReport, buildJourneys, type AttributionOrder, type PixelEventRow } from "@/lib/attribution/report";
import { sessionise, touchpointsFor, type TouchEvent } from "@/lib/attribution/sessions";
import { generateDemoData, prng } from "@/lib/demo/generate";
import { DEMO_PIXEL_DAYS, generateDemoTouchpoints } from "@/lib/demo/touchpoints";
import { cleanPath, normalizeOrderId, normalizeOrigin, parseOriginList, pixelPayload, toPixelRow } from "@/lib/pixel/event";
import { pixelSnippet } from "@/lib/pixel/snippet";

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1, 12);

describe("allocateCents", () => {
  it("splits into whole cents that add up exactly, largest remainders first", () => {
    expect(allocateCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateCents(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(allocateCents(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocateCents(0, [0.4, 0.2, 0.4])).toEqual([0, 0, 0]);
    expect(allocateCents(1999, [0.4, 0.1, 0.1, 0.4])).toEqual([800, 200, 200, 799]);
    expect(() => allocateCents(10.5, [1])).toThrow();
    expect(() => allocateCents(10, [0, 0])).toThrow();
  });

  it("adds up exactly for thousands of random totals and weights", () => {
    const rnd = prng(42);
    for (let i = 0; i < 5000; i++) {
      const total = Math.floor((rnd.next() - 0.2) * 1_000_000);
      const n = 1 + Math.floor(rnd.next() * 9);
      const w = Array.from({ length: n }, () => rnd.next() + 0.001);
      const parts = allocateCents(total, w);
      expect(parts.reduce((s, p) => s + p, 0)).toBe(total);
      for (const p of parts) expect(Number.isInteger(p)).toBe(true);
    }
  });
});

describe("attribution models", () => {
  const chans: Channel[] = ["meta", "email", "direct", "google", "direct"];

  it("first, last and last non-direct click give all credit to one touchpoint", () => {
    expect(modelWeights("first_click", chans)).toEqual([1, 0, 0, 0, 0]);
    expect(modelWeights("last_click", chans)).toEqual([0, 0, 0, 0, 1]);
    expect(modelWeights("last_non_direct", chans)).toEqual([0, 0, 0, 1, 0]);
    expect(modelWeights("last_non_direct", ["direct", "direct"])).toEqual([0, 1]);
    expect(modelWeights("last_click", [])).toEqual([]);
  });

  it("linear shares equally; position-based is 40/20/40 (50/50 for two, all for one)", () => {
    expect(modelWeights("linear", chans)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2]);
    const pb = modelWeights("position_based", chans);
    expect(pb[0]).toBe(0.4);
    expect(pb[4]).toBe(0.4);
    expect(pb[1]! + pb[2]! + pb[3]!).toBeCloseTo(0.2, 12);
    expect(modelWeights("position_based", ["meta", "email"])).toEqual([0.5, 0.5]);
    expect(modelWeights("position_based", ["meta"])).toEqual([1]);
  });

  it("every model sums to the order's revenue exactly in cents", () => {
    const rnd = prng(7);
    const all: Channel[] = ["meta", "google", "email", "direct", "organic_search", "tiktok"];
    for (let i = 0; i < 2000; i++) {
      const revenue = Math.round(rnd.next() * 50_000) / 100 + 0.01;
      const n = 1 + Math.floor(rnd.next() * 7);
      const ch = Array.from({ length: n }, () => all[Math.floor(rnd.next() * all.length)]!);
      for (const m of MODELS) {
        const parts = allocateCents(toCents(revenue), modelWeights(m, ch));
        expect(parts.reduce((s, p) => s + p, 0)).toBe(toCents(revenue));
      }
    }
  });
});

describe("channel classifier", () => {
  const cases: [Parameters<typeof classifyChannel>[0], Channel][] = [
    [{ utmSource: "facebook", utmMedium: "paid", utmCampaign: "123" }, "meta"],
    [{ utmSource: "ig", utmMedium: "cpc" }, "meta"],
    [{ clickId: "fbclid" }, "meta"],
    [{ clickId: "fbclid", utmSource: "facebook", utmMedium: "social" }, "organic_social"],
    [{ utmSource: "instagram", utmMedium: "bio" }, "organic_social"],
    [{ clickId: "gclid" }, "google"],
    [{ utmSource: "google", utmMedium: "cpc" }, "google"],
    [{ utmSource: "google", utmMedium: "organic" }, "organic_search"],
    [{ clickId: "ttclid", utmSource: "whatever" }, "tiktok"],
    [{ utmSource: "tiktok", utmMedium: "paid" }, "tiktok"],
    [{ clickId: "msclkid" }, "bing"],
    [{ utmSource: "pinterest", utmMedium: "cpc" }, "pinterest"],
    [{ utmSource: "klaviyo", utmMedium: "email" }, "email"],
    [{ utmSource: "newsletter" }, "email"],
    [{ utmSource: "Klaviyo", utmMedium: "flow" }, "email"],
    [{ utmSource: "postscript", utmMedium: "sms" }, "sms"],
    [{ utmSource: "partner", utmMedium: "affiliate" }, "affiliate"],
    [{ utmSource: "chatgpt.com" }, "ai"],
    [{ referrerHost: "chatgpt.com" }, "ai"],
    [{ referrerHost: "gemini.google.com" }, "ai"],
    [{ utmSource: "reddit", utmMedium: "cpm" }, "paid_other"],
    [{ utmSource: "blog", utmMedium: "referral" }, "referral"],
    [{ referrerHost: "google.com" }, "organic_search"],
    [{ referrerHost: "www.google.co.uk" }, "organic_search"],
    [{ referrerHost: "duckduckgo.com" }, "organic_search"],
    [{ referrerHost: "l.instagram.com" }, "organic_social"],
    [{ referrerHost: "t.co" }, "organic_social"],
    [{ referrerHost: "mail.google.com" }, "email"],
    [{ referrerHost: "brewguide.example" }, "referral"],
    [{}, "direct"],
    [{ utmSource: "", referrerHost: null }, "direct"],
  ];
  it.each(cases)("%o → %s", (input, expected) => {
    expect(classifyChannel(input)).toBe(expected);
  });

  it("drops the shop itself, its allowed addresses, Shopify checkout and payment steps as referrers", () => {
    expect(externalReferrer("coffee.example", "coffee.example")).toBeNull();
    expect(externalReferrer("www.coffee.example", "coffee.example")).toBeNull();
    expect(externalReferrer("coffee.myshopify.com", "coffee.example")).toBeNull();
    expect(externalReferrer("shop.example", "checkout.example", ["shop.example"])).toBeNull();
    expect(externalReferrer("www.paypal.com", "coffee.example")).toBeNull();
    expect(externalReferrer("checkout.shopify.com", "coffee.example")).toBeNull();
    expect(externalReferrer("google.com", "coffee.example")).toBe("google.com");
    expect(externalReferrer(null, "coffee.example")).toBeNull();
  });
});

describe("sessionisation", () => {
  const ev = (minutes: number, extra: Partial<TouchEvent> = {}): TouchEvent => ({ at: T0 + minutes * MIN, name: "page_viewed", ...extra });

  it("starts a new session after 30 minutes without an event, not before", () => {
    const s = sessionise([ev(0, { utmSource: "facebook", utmMedium: "paid" }), ev(10), ev(40), ev(70.5), ev(80)]);
    expect(s.map((x) => x.events.length)).toEqual([3, 2]);
    expect(s[0]!.channel).toBe("meta");
    expect(s[1]!.channel).toBe("direct");
    expect(s[0]!.end).toBe(T0 + 40 * MIN);
  });

  it("exactly 30 minutes is still the same session", () => {
    expect(sessionise([ev(0), ev(30)])).toHaveLength(1);
    expect(sessionise([ev(0), ev(30.01)])).toHaveLength(2);
  });

  it("a new source inside 30 minutes starts a new session; the same source or no source does not", () => {
    const s = sessionise([
      ev(0, { referrerHost: "google.com" }),
      ev(2),
      ev(4, { referrerHost: "google.com" }),
      ev(6, { utmSource: "klaviyo", utmMedium: "email", utmCampaign: "Abandoned cart" }),
      ev(8),
    ]);
    expect(s.map((x) => x.channel)).toEqual(["organic_search", "email"]);
    expect(s.map((x) => x.events.length)).toEqual([3, 2]);
    expect(s[1]!.utmCampaign).toBe("Abandoned cart");
  });

  it("sorts events itself and keeps the landing path of the first event", () => {
    const s = sessionise([ev(5, { path: "/cart" }), ev(0, { path: "/products/a", clickId: "gclid" })]);
    expect(s).toHaveLength(1);
    expect(s[0]!.landingPath).toBe("/products/a");
    expect(s[0]!.channel).toBe("google");
  });

  it("touchpoints are the sessions that started inside the lookback window and before the conversion", () => {
    const s = sessionise([ev(-40 * 24 * 60), ev(-10 * 24 * 60), ev(0), ev(60)]);
    expect(touchpointsFor(s, T0 + 5 * MIN, 30)).toHaveLength(2);
    expect(touchpointsFor(s, T0 + 5 * MIN, 60)).toHaveLength(3);
  });
});

describe("journeys and the report", () => {
  const e = (visitor: string, minutes: number, extra: Partial<PixelEventRow> = {}): PixelEventRow => ({
    visitor,
    client: null,
    orderId: null,
    at: T0 + minutes * MIN,
    name: "page_viewed",
    ...extra,
  });
  const orders: AttributionOrder[] = [
    { id: "gid://shopify/Order/1", name: "#1", createdAt: T0, revenue: 100.01, profit: 40.33 },
    { id: "gid://shopify/Order/2", name: "#2", createdAt: T0, revenue: 59.99, profit: -3.5 },
    { id: "gid://shopify/Order/3", name: "#3", createdAt: T0, revenue: 20, profit: 5 },
  ];
  const events: PixelEventRow[] = [
    e("a", -3 * 24 * 60, { utmSource: "facebook", utmMedium: "paid", utmCampaign: "120210000000001" }),
    e("a", -1 * 24 * 60, { utmSource: "klaviyo", utmMedium: "email", utmCampaign: "Abandoned cart" }),
    e("a", -10),
    e("a", 0, { name: "checkout_completed", orderId: "gid://shopify/Order/1" }),
    // Order 2: storefront and checkout have different visitor ids, joined by Shopify's client id.
    e("b", -2 * 24 * 60, { clickId: "gclid", client: "cb" }),
    e("b2", 0, { name: "checkout_completed", orderId: "gid://shopify/Order/2", client: "cb" }),
    // A stranger's events never join.
    e("z", -5, { utmSource: "tiktok", utmMedium: "paid" }),
  ];

  it("joins checkout_completed to orders, follows Shopify's client id, and leaves unseen orders unmatched", () => {
    const j = buildJourneys(orders, events, 30);
    expect([...j.keys()].sort()).toEqual(["gid://shopify/Order/1", "gid://shopify/Order/2"]);
    expect(j.get("gid://shopify/Order/1")!.touchpoints.map((t) => t.channel)).toEqual(["meta", "email", "direct"]);
    expect(j.get("gid://shopify/Order/2")!.touchpoints.map((t) => t.channel)).toEqual(["google", "direct"]);
    expect(buildJourneys(orders, events, 2).get("gid://shopify/Order/1")!.touchpoints.map((t) => t.channel)).toEqual(["email", "direct"]);
  });

  it("order shares are rounded so channel rows add up to the matched orders exactly (linear over 3 touches: 0.34 + 0.33 + 0.33)", () => {
    const j = buildJourneys(orders.slice(0, 1), events, 30);
    const r = attributionReport(orders.slice(0, 1), j, "linear", { byChannel: {}, metaCampaigns: [] }, 30);
    expect(r.channels.map((c) => c.orders).sort()).toEqual([0.33, 0.33, 0.34]);
    expect(Math.round(r.channels.reduce((s, c) => s + c.orders, 0) * 100)).toBe(100);
    for (const ch of new Set(r.campaigns.map((c) => c.channel))) {
      const sum = r.campaigns.filter((c) => c.channel === ch).reduce((s, c) => s + c.orders, 0);
      expect(Math.round(sum * 100)).toBe(Math.round(r.channels.find((c) => c.channel === ch)!.orders * 100));
    }
  });

  it("every model's channel totals add up to the matched revenue and profit exactly", () => {
    const j = buildJourneys(orders, events, 30);
    for (const m of MODELS) {
      const r = attributionReport(orders, j, m, { byChannel: { meta: 50, google: 10 }, metaCampaigns: [] }, 30);
      expect(toCents(r.channels.reduce((s, c) => s + c.revenue, 0))).toBe(toCents(100.01 + 59.99));
      expect(toCents(r.channels.reduce((s, c) => s + c.contribution, 0))).toBe(toCents(40.33 - 3.5));
      expect(Math.round(r.channels.reduce((s, c) => s + c.orders, 0) * 100)).toBe(200);
      expect(r.unmatched).toEqual({ orders: 1, revenue: 20, contribution: 5 });
      expect(r.matchedRevenue + r.unmatched.revenue).toBeCloseTo(r.revenue, 9);
    }
  });

  it("puts spend, ROAS and profit on paid channels and matches Meta campaigns by id or name", () => {
    const j = buildJourneys(orders, events, 30);
    const metaCampaigns = [
      { id: "120210000000001", name: "Prospecting | Advantage+", spend: 20, purchaseValue: 300, purchases: 4 },
      { id: "999", name: "Retargeting", spend: 5, purchaseValue: 0, purchases: 0 },
    ];
    const r = attributionReport(orders, j, "first_click", { byChannel: { meta: 25, google: 10, tiktok: 7 }, metaCampaigns }, 30);
    const meta = r.channels.find((c) => c.channel === "meta")!;
    expect(meta.revenue).toBe(100.01);
    expect(meta.spend).toBe(25);
    expect(meta.roas).toBeCloseTo(100.01 / 25, 9);
    expect(meta.profit).toBe(15.33);
    // TikTok had spend and no orders: shown with zero revenue.
    expect(r.channels.find((c) => c.channel === "tiktok")).toMatchObject({ revenue: 0, spend: 7, profit: -7 });
    expect(r.channels.find((c) => c.channel === "email")).toBeUndefined();
    const cmp = r.meta.find((m) => m.campaignId === "120210000000001")!;
    expect(cmp).toMatchObject({ metaRevenue: 300, pixelRevenue: 100.01, spend: 20 });
    expect(r.campaigns.find((c) => c.channel === "meta")!.campaign).toBe("Prospecting | Advantage+");
    // Tagged with the campaign name instead of its id.
    const byName = events.map((x) => (x.utmCampaign === "120210000000001" ? { ...x, utmCampaign: "prospecting | advantage+" } : x));
    const r2 = attributionReport(orders, buildJourneys(orders, byName, 30), "first_click", { byChannel: {}, metaCampaigns }, 30);
    expect(r2.meta.find((m) => m.campaignId === "120210000000001")!.pixelRevenue).toBe(100.01);
  });

  it("demo touchpoints are deterministic, start at the install and match most orders", () => {
    const end = "2026-12-03";
    const data = generateDemoData(end);
    const now = Date.UTC(2026, 11, 4);
    const a = generateDemoTouchpoints(data, "Northbound Coffee Gear", end, 1, now);
    const b = generateDemoTouchpoints(data, "Northbound Coffee Gear", end, 1, now);
    expect(a.length).toBe(b.length);
    expect(a.slice(0, 50)).toEqual(b.slice(0, 50));
    const install = Date.UTC(2026, 11, 3) - DEMO_PIXEL_DAYS * DAY;
    expect(a.every((x) => x.at.getTime() >= install - DAY)).toBe(true);
    const recent = data.orders.filter((o) => o.createdAt.getTime() > install + DAY && o.createdAt.getTime() < now - DAY);
    const rows: PixelEventRow[] = a.map((x) => ({ ...x, at: x.at.getTime() }));
    const j = buildJourneys(
      recent.map((o) => ({ id: o.id, name: o.name, createdAt: o.createdAt.getTime(), revenue: 10, profit: 1 })),
      rows,
      30,
    );
    const rate = j.size / recent.length;
    expect(rate).toBeGreaterThan(0.75);
    expect(rate).toBeLessThan(0.92);
    const channels = new Set([...j.values()].flatMap((x) => x.touchpoints.map((t) => t.channel)));
    for (const c of ["meta", "google", "email", "organic_search", "direct"]) expect(channels.has(c as Channel)).toBe(true);
  });
});

describe("pixel event privacy", () => {
  const now = new Date(T0);
  const base = { v: 1 as const, id: "sh-123", n: "page_viewed" as const, t: T0, vid: "abcdef0123456789", u: "https://coffee.example/products/grinder" };

  it("keeps host and path only, UTM values without emails, click id names, referrer hosts", () => {
    const p = pixelPayload.parse({
      ...base,
      u: "https://Coffee.example/products/grinder?utm_source=facebook&utm_medium=paid&utm_campaign=123&utm_term=me%40mail.com&fbclid=SECRETCLICK&email=me@mail.com&discount=VIP",
      r: "https://www.instagram.com/some/profile?x=1",
      cid: "shopify-client-1",
    });
    const row = toPixelRow(1, p, { userAgent: "x".repeat(400), ownHosts: [], now })!;
    expect(row).toMatchObject({ host: "coffee.example", path: "/products/grinder", utmSource: "facebook", utmCampaign: "123", utmTerm: null, clickId: "fbclid", referrerHost: "instagram.com" });
    const stored = JSON.stringify(row);
    for (const secret of ["SECRETCLICK", "me@mail.com", "me%40mail.com", "VIP", "abcdef0123456789", "shopify-client-1", "/some/profile"]) expect(stored).not.toContain(secret);
    expect(row.userAgent).toHaveLength(120);
    expect(row.visitor).not.toBe(toPixelRow(2, p, { userAgent: null, ownHosts: [], now })!.visitor);
  });

  it("drops unknown fields, masks tokens and emails in paths, and only checkout_completed keeps an order id", () => {
    const parsed = pixelPayload.safeParse({ ...base, email: "me@mail.com", phone: "+1 555", u: "https://coffee.example/checkouts/cn/Z2NwLWV1cm9wZS13ZXN0NDowMUpBQkNERUY/thank-you" });
    expect(parsed.success).toBe(true);
    expect(JSON.stringify(parsed.data)).not.toContain("me@mail.com");
    expect(cleanPath("/account/me@mail.com/orders")).toBe("/account/:email/orders");
    expect(toPixelRow(1, parsed.data!, { userAgent: null, ownHosts: [], now })!.path).toBe("/checkouts/cn/:id/thank-you");
    const pv = toPixelRow(1, pixelPayload.parse({ ...base, o: "55" }), { userAgent: null, ownHosts: [], now })!;
    expect(pv.orderId).toBeNull();
    const done = toPixelRow(1, pixelPayload.parse({ ...base, n: "checkout_completed", o: "55", ct: "tok_1", val: 42.5, cur: "USD" }), { userAgent: null, ownHosts: [], now })!;
    expect(done).toMatchObject({ orderId: "gid://shopify/Order/55", checkoutToken: "tok_1", value: 42.5, currency: "USD" });
  });

  it("normalises order ids, origins and origin lists", () => {
    expect(normalizeOrderId("gid://shopify/Order/123")).toBe("gid://shopify/Order/123");
    expect(normalizeOrderId("gid://shopify/OrderIdentity/123")).toBe("gid://shopify/Order/123");
    expect(normalizeOrderId("123")).toBe("gid://shopify/Order/123");
    expect(normalizeOrderId("drop table")).toBeNull();
    expect(normalizeOrigin("Coffee.example/")).toBe("https://coffee.example");
    expect(normalizeOrigin("javascript:alert(1)")).toBeNull();
    expect(parseOriginList("https://a.example\nb.myshopify.com, https://a.example")).toEqual(["https://a.example", "https://b.myshopify.com"]);
    expect(() => parseOriginList("not a domain")).toThrow(/not a shop address/);
  });

  it("rejects bad payloads", () => {
    expect(pixelPayload.safeParse({ ...base, n: "purchase" }).success).toBe(false);
    expect(pixelPayload.safeParse({ ...base, vid: "short" }).success).toBe(false);
    expect(pixelPayload.safeParse({ ...base, v: 2 }).success).toBe(false);
    expect(pixelPayload.safeParse({ ...base, u: "x".repeat(3000) }).success).toBe(false);
    expect(pixelPayload.safeParse({ ...base, val: -1 }).success).toBe(false);
    expect(toPixelRow(1, pixelPayload.parse({ ...base, u: "javascript:alert(1)" }), { userAgent: null, ownHosts: [], now })).toBeNull();
  });
});

describe("the custom pixel snippet", () => {
  async function run(consent: Record<string, boolean> | null, opts: { withdraw?: boolean } = {}) {
    const sent: { url: string; body: unknown; init: RequestInit }[] = [];
    const handlers = new Map<string, (e: unknown) => unknown>();
    const storage = new Map<string, string>();
    const consent$: { cb: ((e: unknown) => void) | null } = { cb: null };
    const code = pixelSnippet({ endpoint: "https://om.example/", key: "omp_" + "k".repeat(32), storeName: "Coffee */ store" });
    runInNewContext(code, {
      init: consent ? { customerPrivacy: consent } : {},
      api: { customerPrivacy: { subscribe: (_: string, cb: (e: unknown) => void) => (consent$.cb = cb) } },
      analytics: { subscribe: (name: string, cb: (e: unknown) => unknown) => handlers.set(name, cb) },
      browser: { localStorage: { getItem: async (k: string) => storage.get(k) ?? null, setItem: async (k: string, v: string) => void storage.set(k, v) } },
      crypto: globalThis.crypto,
      fetch: async (url: string, init: RequestInit) => {
        sent.push({ url, init, body: JSON.parse(String(init.body)) });
        return new Response(null, { status: 204 });
      },
      Uint8Array,
      Array,
      Object,
      String,
      JSON,
    });
    if (opts.withdraw) consent$.cb?.({ customerPrivacy: { analyticsProcessingAllowed: false, marketingAllowed: true } });
    const ctx = { document: { location: { href: "https://coffee.example/?utm_source=facebook" }, referrer: "https://l.facebook.com/" } };
    await handlers.get("page_viewed")!({ id: "e1", name: "page_viewed", timestamp: "2026-11-01T12:00:00.000Z", clientId: "cid-1", context: ctx });
    await handlers.get("checkout_completed")!({
      id: "e2",
      name: "checkout_completed",
      timestamp: "2026-11-01T12:10:00.000Z",
      clientId: "cid-1",
      context: ctx,
      data: { checkout: { token: "tok", order: { id: "6101001" }, totalPrice: { amount: 61.5, currencyCode: "USD" } } },
    });
    return { sent, handlers };
  }

  it("subscribes to the five standard events and sends valid payloads when analytics and marketing are allowed", async () => {
    const { sent, handlers } = await run({ analyticsProcessingAllowed: true, marketingAllowed: true });
    expect([...handlers.keys()].sort()).toEqual(["checkout_completed", "checkout_started", "page_viewed", "product_added_to_cart", "product_viewed"]);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.url).toBe(`https://om.example/api/pixel?k=omp_${"k".repeat(32)}`);
    expect(sent[0]!.init).toMatchObject({ method: "POST", keepalive: true, credentials: "omit" });
    for (const s of sent) expect(pixelPayload.safeParse(s.body).success).toBe(true);
    expect(sent[1]!.body).toMatchObject({ n: "checkout_completed", o: "6101001", ct: "tok", val: 61.5, cur: "USD" });
    // The same visitor id for both events.
    expect((sent[0]!.body as { vid: string }).vid).toBe((sent[1]!.body as { vid: string }).vid);
  });

  it("sends nothing without consent, and stops when consent is withdrawn", async () => {
    expect((await run({ analyticsProcessingAllowed: false, marketingAllowed: true })).sent).toHaveLength(0);
    expect((await run({ analyticsProcessingAllowed: true, marketingAllowed: false })).sent).toHaveLength(0);
    expect((await run({ analyticsProcessingAllowed: true, marketingAllowed: true }, { withdraw: true })).sent).toHaveLength(0);
  });
});

describe("pixel warnings", () => {
  const now = new Date(T0);
  it("says nothing loud before the pixel was installed, and warns about silence, refusals and low match rates", () => {
    expect(pixelWarnings({ lastEventAt: null, allowedOrigins: [], refused: [], now }).map((w) => w.title)).toEqual(["No pixel events received yet"]);
    const w = pixelWarnings({
      lastEventAt: new Date(T0 - 2 * DAY),
      allowedOrigins: ["https://a.example"],
      refused: [{ origin: "https://b.example", count: 3 }],
      matchRate: 0.4,
      eligibleOrders: 100,
      now,
    });
    expect(w.map((x) => x.title)).toEqual(["Events from https://b.example are refused", "No events in the last 24 hours", "Low match rate: 40 % of orders have a pixel journey"]);
    expect(pixelWarnings({ lastEventAt: new Date(T0 - MIN), allowedOrigins: ["https://a.example"], refused: [], matchRate: 0.4, eligibleOrders: 5, now })).toEqual([]);
  });
});
