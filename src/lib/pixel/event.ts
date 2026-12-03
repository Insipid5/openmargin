/*
 * What the pixel may send, and what is kept of it. Pure: no database, no request.
 *
 * Privacy rules, enforced here:
 * - Only the fields below are read; anything else in the payload is dropped.
 * - Pages are kept as host + path, never the query string (it can hold emails, tokens, discount codes).
 *   Only utm_* values are taken from it, and a value that looks like an email address is dropped.
 * - Click ids (fbclid, gclid, ttclid, msclkid) are kept as their name, not their value.
 * - The referrer is kept as a host only, and dropped when it is the shop itself or a payment step.
 * - The visitor id and Shopify's client id are stored as hashes. No IP address, email, phone or name.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { PIXEL_EVENTS } from "@/db/schema";
import { CLICK_IDS, externalReferrer } from "@/lib/attribution/channels";

/** Largest request body accepted, in bytes. A real event is about 600 bytes. */
export const MAX_PIXEL_BODY = 8 * 1024;
export const MAX_UA = 120;

const short = (max: number) => z.string().max(max);

export const pixelPayload = z.object({
  v: z.literal(1),
  id: z.string().regex(/^[\w:.-]{1,100}$/, "bad event id"),
  n: z.enum(PIXEL_EVENTS),
  /** Event time, epoch ms or ISO. */
  t: z.union([z.number().finite(), z.string().max(40)]),
  vid: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "bad visitor id"),
  cid: short(100).nullish(),
  u: short(2048),
  r: short(2048).nullish(),
  o: short(100).nullish(),
  ct: short(100).nullish(),
  val: z.number().finite().min(0).max(100_000_000).nullish(),
  cur: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullish(),
});
export type PixelPayload = z.infer<typeof pixelPayload>;

export interface PixelRow {
  eventId: string;
  name: (typeof PIXEL_EVENTS)[number];
  at: Date;
  visitor: string;
  client: string | null;
  host: string | null;
  path: string | null;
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

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const MAX_UTM = 150;

/** A store-scoped, one-way hash of an identifier. */
export function pixelHash(storeId: number, kind: string, value: string): string {
  return createHash("sha256").update(`openmargin-pixel:${storeId}:${kind}:${value}`).digest("base64url").slice(0, 27);
}

function utm(params: URLSearchParams, name: string): string | null {
  const v = params.get(name)?.trim();
  if (!v || EMAIL.test(v)) return null;
  return v.slice(0, MAX_UTM);
}

/** Path with long opaque segments (checkout tokens, ids) and email-like segments masked. */
export function cleanPath(pathname: string): string {
  const segs = pathname.split("/").map((s) => {
    let d = s;
    try {
      d = decodeURIComponent(s);
    } catch {
      /* keep raw */
    }
    if (EMAIL.test(d)) return ":email";
    if (/^[A-Za-z0-9_-]{24,}$/.test(d)) return ":id";
    return s;
  });
  return segs.join("/").slice(0, 300) || "/";
}

/** Shopify order ids arrive as "123", "gid://shopify/Order/123" or "gid://shopify/OrderIdentity/123"; stored orders use the first gid form. */
export function normalizeOrderId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = /^(?:gid:\/\/shopify\/Order(?:Identity)?\/)?(\d{1,20})$/.exec(raw.trim());
  return m ? `gid://shopify/Order/${m[1]}` : null;
}

function eventTime(t: number | string, now: Date): Date {
  const ms = typeof t === "number" ? t : Date.parse(t);
  // Clocks in browsers are often off; far-off times are replaced by the time it arrived.
  if (!Number.isFinite(ms) || Math.abs(ms - now.getTime()) > 86_400_000) return now;
  return new Date(ms);
}

/** Turns a validated payload into the row that is stored. Null when the page URL is not http(s). */
export function toPixelRow(storeId: number, p: PixelPayload, opts: { userAgent: string | null; ownHosts: readonly string[]; now: Date }): PixelRow | null {
  let url: URL;
  try {
    url = new URL(p.u);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  let refHost: string | null = null;
  if (p.r) {
    try {
      refHost = new URL(p.r).hostname.toLowerCase();
    } catch {
      refHost = null;
    }
  }
  const q = url.searchParams;
  const clickId = CLICK_IDS.find((k) => q.has(k)) ?? (q.has("gbraid") || q.has("wbraid") ? "gclid" : null);
  const completed = p.n === "checkout_completed";
  const checkout = p.n === "checkout_started" || completed;
  return {
    eventId: p.id,
    name: p.n,
    at: eventTime(p.t, opts.now),
    visitor: pixelHash(storeId, "v", p.vid),
    client: p.cid ? pixelHash(storeId, "c", p.cid) : null,
    host: url.hostname.toLowerCase().slice(0, 253),
    path: cleanPath(url.pathname),
    referrerHost: externalReferrer(refHost, url.hostname, opts.ownHosts),
    utmSource: utm(q, "utm_source"),
    utmMedium: utm(q, "utm_medium"),
    utmCampaign: utm(q, "utm_campaign"),
    utmContent: utm(q, "utm_content"),
    utmTerm: utm(q, "utm_term"),
    clickId,
    orderId: completed ? normalizeOrderId(p.o) : null,
    checkoutToken: checkout && p.ct && /^[\w-]{1,100}$/.test(p.ct) ? p.ct : null,
    value: checkout || p.n === "product_added_to_cart" || p.n === "product_viewed" ? (p.val ?? null) : null,
    currency: p.cur ?? null,
    userAgent: opts.userAgent ? opts.userAgent.slice(0, MAX_UA) : null,
  };
}

/** "https://Shop.example/" → "https://shop.example"; null for anything that is not an http(s) origin. */
export function normalizeOrigin(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Hostnames of the allowed origins, for treating them as internal referrers. */
export const originHosts = (origins: readonly string[]) =>
  origins.flatMap((o) => {
    try {
      return [new URL(o).hostname];
    } catch {
      return [];
    }
  });

export const MAX_ORIGINS = 10;

/** One shop address per line (or comma-separated), normalised and de-duplicated. Throws on anything that is not one. */
export function parseOriginList(text: string): string[] {
  const parts = text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const o = normalizeOrigin(p);
    if (!o) throw new Error(`"${p.slice(0, 60)}" is not a shop address. Use the form https://shop.example.`);
    if (!out.includes(o)) out.push(o);
  }
  if (out.length > MAX_ORIGINS) throw new Error(`At most ${MAX_ORIGINS} addresses.`);
  return out;
}
