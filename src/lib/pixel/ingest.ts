/*
 * POST /api/pixel: the only write path that is open to the internet. A request needs a
 * store's ingest key (public, write-only), must come from one of that store's allowed
 * shop origins, is rate-limited per address and per store, size-limited and validated.
 * The address is used only as a hashed rate-limit key in memory and then forgotten.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gte, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/db";
import { pixelEvents, pixelSettings } from "@/db/schema";
import { RateLimiter } from "@/lib/rate-limit";
import { MAX_PIXEL_BODY, normalizeOrigin, originHosts, pixelPayload, toPixelRow } from "./event";

export const INGEST_KEY = /^omp_[A-Za-z0-9_-]{32}$/;

export function generateIngestKey(): string {
  return `omp_${randomBytes(24).toString("base64url")}`;
}

export interface PixelLimits {
  /** Requests per minute from one address (all stores). */
  perAddress: RateLimiter;
  /** Events per minute into one store. */
  perStore: RateLimiter;
  /** Events per minute from one visitor id of one store. */
  perVisitor: RateLimiter;
  /** Stored events per store per UTC day. */
  daily: DailyCap;
}

/**
 * Caps the events stored per store per UTC day. The count starts from the database the first
 * time a store sends on a day (so a restart does not reset it), then is kept in memory.
 */
export class DailyCap {
  private readonly counts = new Map<number, { day: string; n: number }>();
  /** Stores that hit the cap, with the UTC day, for the Data health page. */
  readonly hit = new Map<number, string>();
  constructor(readonly limit: number) {}

  async take(storeId: number, now: Date, countSince: (start: Date) => Promise<number>): Promise<boolean> {
    const day = now.toISOString().slice(0, 10);
    let c = this.counts.get(storeId);
    if (!c || c.day !== day) {
      c = { day, n: await countSince(new Date(`${day}T00:00:00Z`)) };
      this.counts.set(storeId, c);
    }
    if (c.n >= this.limit) {
      this.hit.set(storeId, day);
      return false;
    }
    c.n += 1;
    return true;
  }
}

export function pixelLimits(perAddress = 240, perStore = 1200, now?: () => number, perVisitor = 60, dailyCap = 200_000): PixelLimits {
  return {
    perAddress: new RateLimiter(perAddress, 60_000, now),
    perStore: new RateLimiter(perStore, 60_000, now),
    perVisitor: new RateLimiter(perVisitor, 60_000, now),
    daily: new DailyCap(dailyCap),
  };
}

const globalForPixelLimits = globalThis as unknown as { __pixelLimits?: PixelLimits };

/** The server's pixel limits (shared by the route and the Data health page). */
export function serverPixelLimits(make: () => PixelLimits): PixelLimits {
  return (globalForPixelLimits.__pixelLimits ??= make());
}

/** The UTC day on which this store last hit its daily event cap, if that was today or yesterday. */
export function dailyCapHit(storeId: number, now = new Date()): string | null {
  const day = globalForPixelLimits.__pixelLimits?.daily.hit.get(storeId);
  if (!day) return null;
  return now.getTime() - new Date(`${day}T00:00:00Z`).getTime() < 2 * 86_400_000 ? day : null;
}

export interface IngestRequest {
  method: string;
  /** The `k` query parameter. */
  key: string | null;
  origin: string | null;
  referer: string | null;
  /** Client address as the proxy chain reports it; only hashed for the rate limit. */
  address: string;
  userAgent: string | null;
  contentLength: number | null;
  /** Reads the body, or returns null once it is over `max` bytes. */
  readBody: (max: number) => Promise<string | null>;
}

export interface IngestResponse {
  status: number;
  headers: Record<string, string>;
  body: string | null;
}

/** Origins seen with a valid key but refused, per store (hosts only, in memory), for the setup page. */
const globalForPixel = globalThis as unknown as { __pixelRefused?: Map<number, Map<string, { count: number; lastAt: number }>> };
const refused = (globalForPixel.__pixelRefused ??= new Map());

export function refusedOrigins(storeId: number, now = Date.now()): { origin: string; count: number; lastAt: Date }[] {
  const m = refused.get(storeId);
  if (!m) return [];
  return [...m.entries()].filter(([, v]) => now - v.lastAt < 86_400_000).map(([origin, v]) => ({ origin, count: v.count, lastAt: new Date(v.lastAt) }));
}

export function clearRefusedOrigins(storeId: number) {
  refused.delete(storeId);
}

function noteRefused(storeId: number, origin: string) {
  const m = refused.get(storeId) ?? new Map<string, { count: number; lastAt: number }>();
  const cur = m.get(origin) ?? { count: 0, lastAt: 0 };
  cur.count += 1;
  cur.lastAt = Date.now();
  m.set(origin, cur);
  if (m.size > 5) {
    const oldest = [...m.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt)[0];
    if (oldest) m.delete(oldest[0]);
  }
  refused.set(storeId, m);
}

/** The origin a request comes from: its Origin header, or (sandboxed pixels send `Origin: null`) its Referer's origin. */
export function requestShopOrigin(origin: string | null, referer: string | null): { origin: string | null; sandboxed: boolean } {
  const o = origin?.trim();
  if (o && o !== "null") return { origin: normalizeOrigin(o), sandboxed: false };
  if (referer) {
    try {
      return { origin: normalizeOrigin(new URL(referer).origin), sandboxed: o === "null" };
    } catch {
      /* fall through */
    }
  }
  return { origin: null, sandboxed: o === "null" };
}

/**
 * The shop origin of the page an event was sent from (the payload's `u`), for a sandboxed pixel whose
 * request carries neither an Origin nor a Referer (Shopify's sandbox iframe may send no Referer).
 * Only used for the allow-list check, which a non-browser client can pass anyway: the key is public.
 */
export function payloadShopOrigin(raw: string): string | null {
  try {
    const u = (JSON.parse(raw) as { u?: unknown }).u;
    return typeof u === "string" ? normalizeOrigin(new URL(u).origin) : null;
  } catch {
    return null;
  }
}

const hashAddress = (a: string) => createHash("sha256").update(`pixel-rl:${a}`).digest("base64url").slice(0, 16);

const json = (status: number, error: string, headers: Record<string, string> = {}): IngestResponse => ({
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  body: JSON.stringify({ error }),
});

/** Handles one request to /api/pixel. `demo` refuses every write (the public demo is read-only). */
export async function handlePixelRequest(db: Db, req: IngestRequest, limits: PixelLimits, opts: { now?: Date; demo?: boolean } = {}): Promise<IngestResponse> {
  const now = opts.now ?? new Date();
  if (req.method !== "POST" && req.method !== "OPTIONS") return json(405, "Use POST.", { Allow: "POST, OPTIONS" });

  const turn = limits.perAddress.take(hashAddress(req.address || "unknown"));
  if (!turn.ok) return json(429, "Too many requests.", { "Retry-After": String(turn.retryAfterSec) });

  if (!req.key || !INGEST_KEY.test(req.key)) return json(401, "Unknown pixel key.");
  const [cfg] = await db.select().from(pixelSettings).where(eq(pixelSettings.ingestKey, req.key));
  if (!cfg) return json(401, "Unknown pixel key.");

  let from = requestShopOrigin(req.origin, req.referer);
  // Read lazily: undefined until read, null when over the size limit.
  let raw: string | null | undefined;
  if (!from.origin && from.sandboxed && req.method === "POST") {
    if (req.contentLength !== null && req.contentLength > MAX_PIXEL_BODY) return json(413, "Event too large.");
    raw = await req.readBody(MAX_PIXEL_BODY);
    if (raw === null) return json(413, "Event too large.");
    const page = payloadShopOrigin(raw);
    if (page) from = { origin: page, sandboxed: true };
  }
  const allowed = cfg.allowedOrigins.map((o) => o.toLowerCase());
  if (!from.origin || !allowed.includes(from.origin)) {
    if (from.origin) noteRefused(cfg.storeId, from.origin);
    return json(403, "This origin may not send events for this store. Add the shop's address under Pixel › Allowed shop addresses.");
  }
  const cors: Record<string, string> = {
    // A sandboxed custom pixel has an opaque origin; the answer has no data, so echoing it is safe.
    "Access-Control-Allow-Origin": from.sandboxed ? "null" : from.origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return { status: 204, headers: cors, body: null };
  if (opts.demo) return json(403, "The demo is read-only.", cors);

  const storeTurn = limits.perStore.take(String(cfg.storeId));
  if (!storeTurn.ok) return json(429, "Too many events for this store.", { ...cors, "Retry-After": String(storeTurn.retryAfterSec) });

  if (raw === undefined) {
    if (req.contentLength !== null && req.contentLength > MAX_PIXEL_BODY) return json(413, "Event too large.", cors);
    raw = await req.readBody(MAX_PIXEL_BODY);
  }
  if (raw === null) return json(413, "Event too large.", cors);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json(400, "Not JSON.", cors);
  }
  const parsed = pixelPayload.safeParse(data);
  if (!parsed.success) return json(400, "Invalid event.", cors);
  const row = toPixelRow(cfg.storeId, parsed.data, { userAgent: req.userAgent, ownHosts: originHosts(cfg.allowedOrigins), now });
  if (!row) return json(400, "Invalid page address.", cors);

  // One visitor id cannot write more than a browser plausibly does; the id is the client's
  // own, so this caps how much one fake journey can grow, not the store total (that is perStore).
  const visitorTurn = limits.perVisitor.take(`${cfg.storeId}|${row.visitor}`);
  if (!visitorTurn.ok) return json(429, "Too many events from this visitor.", { ...cors, "Retry-After": String(visitorTurn.retryAfterSec) });
  const underCap = await limits.daily.take(cfg.storeId, now, async (start) => {
    const [r] = await db
      .select({ n: count() })
      .from(pixelEvents)
      .where(and(eq(pixelEvents.storeId, cfg.storeId), gte(pixelEvents.receivedAt, start)));
    return Number(r?.n ?? 0);
  });
  if (!underCap) return json(429, "This store's daily event limit is reached.", { ...cors, "Retry-After": "3600" });

  await db
    .insert(pixelEvents)
    .values({ ...row, storeId: cfg.storeId, receivedAt: now })
    .onConflictDoNothing({ target: [pixelEvents.storeId, pixelEvents.eventId] });
  // Recorded at most every 30 s, for the install check.
  await db
    .update(pixelSettings)
    .set({ lastEventAt: now })
    .where(and(eq(pixelSettings.storeId, cfg.storeId), or(isNull(pixelSettings.lastEventAt), lt(pixelSettings.lastEventAt, new Date(now.getTime() - 30_000)))));
  return { status: 204, headers: { ...cors, "Cache-Control": "no-store" }, body: null };
}
