/**
 * Generated pixel events for the demo stores, so Attribution and every order's journey look
 * alive. A separate random stream from the orders, so the rest of the demo data is unchanged.
 * Same seed + same data ⇒ identical events.
 */
import type { PixelEventName } from "@/db/schema";
import { addDays, toDayKey } from "@/lib/metrics/dates";
import { prng, type DemoData } from "./generate";

/** The demo pixel was installed this many days before the last demo day. */
export const DEMO_PIXEL_DAYS = 60;
/** Share of orders the pixel sees (the rest: declined cookies, ad blockers). */
export const DEMO_MATCH_RATE = 0.84;

export interface DemoPixelEvent {
  eventId: string;
  name: PixelEventName;
  at: Date;
  visitor: string;
  client: string | null;
  host: string;
  path: string;
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  clickId: string | null;
  orderId: string | null;
  checkoutToken: string | null;
  value: number | null;
  currency: string | null;
  userAgent: string | null;
}

type Kind = "meta" | "google" | "tiktok" | "email" | "sms" | "organic_search" | "organic_social" | "referral" | "ai" | "direct";

const UAS = [
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
].map((u) => u.slice(0, 120));

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function demoShopHosts(storeName: string): { host: string; myshopify: string } {
  const s = slug(storeName).split("-").slice(0, 2).join("");
  return { host: `${s}.example`, myshopify: `${s}.myshopify.com` };
}

export function generateDemoTouchpoints(data: DemoData, storeName: string, endDay: string, seed = 20261203, now = Date.now()): DemoPixelEvent[] {
  const rnd = prng(seed);
  const tz = data.settings.timezone;
  const { host } = demoShopHosts(storeName);
  const installDay = addDays(endDay, -(DEMO_PIXEL_DAYS - 1));
  const products = data.products.map((p) => `/products/${slug(p.title)}`);
  const events: DemoPixelEvent[] = [];
  let seq = 0;
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rnd.next() * 16).toString(16)).join("");

  // Meta campaigns and ads with spend on each day, weighted by spend.
  const metaByDay = new Map<string, { id: string; name: string; adId: string; spend: number }[]>();
  for (const a of data.adInsights) {
    if (a.date < installDay || a.spend <= 0) continue;
    const list = metaByDay.get(a.date) ?? [];
    list.push({ id: a.campaignId, name: a.campaignName, adId: a.adId, spend: a.spend });
    metaByDay.set(a.date, list);
  }
  const manualByDay = new Map<string, Set<string>>();
  for (const m of data.manualAdSpend) {
    const set = manualByDay.get(m.date) ?? new Set<string>();
    set.add(m.channel);
    manualByDay.set(m.date, set);
  }

  const visitorOf = new Map<string, { vid: string; cid: string }>();
  const orderCount = new Map<string, number>();
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd.next() * xs.length)]!;
  const weighted = <T,>(pairs: readonly (readonly [T, number])[]): T => {
    const total = pairs.reduce((s, [, w]) => s + w, 0);
    let r = rnd.next() * total;
    for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
    return pairs[pairs.length - 1]![0];
  };

  function source(kind: Kind, day: string): Partial<DemoPixelEvent> | null {
    switch (kind) {
      case "meta": {
        const ads = metaByDay.get(day);
        if (!ads?.length) return null;
        const total = ads.reduce((s, a) => s + a.spend, 0);
        let r = rnd.next() * total;
        const ad = ads.find((a) => (r -= a.spend) <= 0) ?? ads[0]!;
        // Most ads are tagged with the campaign id; one in eight with the name, as older ads often are.
        return { utmSource: rnd.next() < 0.7 ? "facebook" : "instagram", utmMedium: "paid", utmCampaign: rnd.next() < 0.875 ? ad.id : ad.name, utmContent: ad.adId, clickId: "fbclid" };
      }
      case "google":
        if (!manualByDay.get(day)?.has("google")) return { referrerHost: "google.com" };
        return { utmSource: "google", utmMedium: "cpc", utmCampaign: weighted([["Brand search", 5], ["Shopping | All products", 4], ["Search | Generic", 2]] as const), clickId: "gclid" };
      case "tiktok":
        if (!manualByDay.get(day)?.has("tiktok")) return null;
        return { utmSource: "tiktok", utmMedium: "paid", utmCampaign: "Spark ads | Creators test", clickId: "ttclid" };
      case "email":
        return { utmSource: "klaviyo", utmMedium: "email", utmCampaign: weighted([["Abandoned cart", 5], ["Weekly newsletter", 3], ["Win-back 60d", 2]] as const) };
      case "sms":
        return { utmSource: "postscript", utmMedium: "sms", utmCampaign: "Restock alert" };
      case "organic_search":
        return { referrerHost: weighted([["google.com", 8], ["bing.com", 1], ["duckduckgo.com", 1]] as const) };
      case "organic_social":
        return { referrerHost: weighted([["instagram.com", 4], ["reddit.com", 3], ["youtube.com", 2], ["t.co", 1]] as const) };
      case "referral":
        return { referrerHost: weighted([["brewguide.example", 3], ["giftideas.example", 2], ["homebarista.example", 2]] as const) };
      case "ai":
        return { referrerHost: weighted([["chatgpt.com", 3], ["perplexity.ai", 1]] as const) };
      case "direct":
        return {};
    }
  }

  function session(kind: Kind, at: number, ids: { vid: string; cid: string | null }, opts: { cart?: boolean; order?: DemoData["orders"][number] } = {}) {
    const day = toDayKey(new Date(at), tz);
    const src = source(kind, day) ?? source("direct", day)!;
    const landing = kind === "meta" || kind === "tiktok" || kind === "google" ? pick(products) : weighted([["/", 5], ["/collections/all", 2], [pick(products), 3]] as const);
    let t = at;
    const push = (name: PixelEventName, path: string, extra: Partial<DemoPixelEvent> = {}) => {
      events.push({
        eventId: `demo-${++seq}`,
        name,
        at: new Date(t),
        visitor: ids.vid,
        client: ids.cid,
        host,
        path,
        referrerHost: null,
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmContent: null,
        utmTerm: null,
        clickId: null,
        orderId: null,
        checkoutToken: null,
        value: null,
        currency: null,
        userAgent: UAS[ids.vid.charCodeAt(1) % UAS.length]!,
        ...extra,
      });
      t += Math.round((20 + rnd.next() * 140) * 1000);
    };
    push("page_viewed", landing, src);
    if (landing.startsWith("/products/")) push("product_viewed", landing, { value: null, currency: data.settings.currency });
    const more = Math.floor(rnd.next() * 3);
    for (let k = 0; k < more; k++) {
      const p = pick(products);
      push("page_viewed", p);
      push("product_viewed", p, { currency: data.settings.currency });
    }
    if (opts.cart || opts.order) push("product_added_to_cart", landing.startsWith("/products/") ? landing : pick(products), { currency: data.settings.currency });
    if (opts.order) {
      const token = hex(32);
      const o = opts.order;
      push("checkout_started", `/checkouts/cn/:id`, { checkoutToken: token, value: o.totalPrice, currency: o.currency });
      t = Math.max(t, o.createdAt.getTime());
      push("checkout_completed", `/checkouts/cn/:id/thank-you`, { checkoutToken: token, orderId: o.id, value: o.totalPrice, currency: o.currency });
    }
  }

  for (const o of data.orders) {
    const day = toDayKey(o.createdAt, tz);
    if (day < installDay) continue;
    const n = (orderCount.get(o.customerId) ?? 0) + 1;
    orderCount.set(o.customerId, n);
    let ids = visitorOf.get(o.customerId);
    if (!ids) {
      ids = { vid: `v${hex(26)}`, cid: `c${hex(26)}` };
      visitorOf.set(o.customerId, ids);
    }
    if (rnd.next() > DEMO_MATCH_RATE) continue;
    const returning = n > 1;
    const k = weighted([[1, 36], [2, 30], [3, 18], [4, 10], [5, 6]] as const);
    const end = o.createdAt.getTime() - Math.round((3 + rnd.next() * 20) * 60_000);
    const starts: number[] = [end];
    for (let i = 1; i < k; i++) starts.unshift(starts[0]! - Math.round((0.15 + rnd.next() ** 1.6 * 14) * 86_400_000));
    const installAt = new Date(`${installDay}T12:00:00Z`).getTime();
    while (starts.length > 1 && starts[0]! < installAt) starts.shift();
    starts.forEach((at, i) => {
      const first = i === 0;
      const last = i === starts.length - 1;
      const kind: Kind = first
        ? returning
          ? weighted([["meta", 30], ["email", 22], ["direct", 14], ["organic_search", 10], ["google", 12], ["sms", 6], ["organic_social", 4], ["ai", 2]] as const)
          : weighted([["meta", 62], ["google", 10], ["tiktok", 4], ["organic_search", 8], ["organic_social", 5], ["referral", 3], ["ai", 3], ["direct", 5]] as const)
        : weighted([["direct", 34], ["meta", 28], ["email", 11], ["google", 13], ["organic_search", 7], ["sms", 3], ["organic_social", 4]] as const);
      // One checkout in ten runs with other storage (another browser profile or app view): only Shopify's client id joins it.
      const vis = last && rnd.next() < 0.1 ? { vid: `v${hex(26)}`, cid: ids.cid } : ids;
      session(kind, at, vis, { order: last ? o : undefined, cart: !last && rnd.next() < 0.3 });
    });
  }

  // Visitors who did not buy, over the last two days, so the install check shows a normal day.
  const recent = data.orders.filter((o) => toDayKey(o.createdAt, tz) >= addDays(endDay, -1)).length;
  for (let i = 0; i < recent * 3; i++) {
    const at = now - Math.round(rnd.next() * 2 * 86_400_000);
    const kind = weighted([["meta", 40], ["direct", 20], ["organic_search", 15], ["google", 10], ["organic_social", 10], ["tiktok", 5]] as const);
    session(kind, at, { vid: `v${hex(26)}`, cid: `c${hex(26)}` }, { cart: rnd.next() < 0.08 });
  }
  return events.filter((e) => e.at.getTime() <= now).sort((a, b) => a.at.getTime() - b.at.getTime());
}
