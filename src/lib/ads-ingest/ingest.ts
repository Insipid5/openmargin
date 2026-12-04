/*
 * POST /api/ingest/ads: the second write path open to the internet, for the generated Google Ads
 * Script. Same rules as the pixel: a store's write-only key, rate limits per address and per
 * store, a size limit, strict validation, and nothing can be read back. The key only writes ad
 * spend for its own store; it never reads anything and cannot touch any other table.
 */
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { adIngest } from "@/db/schema";
import type { FetchLike } from "@/lib/http";
import { MissingRateError } from "@/lib/metrics/fx-daily";
import { RateLimiter } from "@/lib/rate-limit";
import { storeCampaignDays } from "./campaign-spend";
import { INGEST_KEY_PATTERN, MAX_INGEST_BODY, readIngestPayload } from "./payload";

export function generateAdIngestKey(): string {
  return `omi_${randomBytes(24).toString("base64url")}`;
}

export const hashAdIngestKey = (key: string) => createHash("sha256").update(`ad-ingest:${key}`).digest("hex");

export interface AdIngestLimits {
  /** Requests per minute from one address. */
  perAddress: RateLimiter;
  /** Requests per minute for one store (the script sends one per run). */
  perStore: RateLimiter;
}

export function adIngestLimits(perAddress = 30, perStore = 12, now?: () => number): AdIngestLimits {
  return { perAddress: new RateLimiter(perAddress, 60_000, now), perStore: new RateLimiter(perStore, 60_000, now) };
}

const globalForLimits = globalThis as unknown as { __adIngestLimits?: AdIngestLimits };
export const serverAdIngestLimits = (make: () => AdIngestLimits) => (globalForLimits.__adIngestLimits ??= make());

export interface AdIngestRequest {
  method: string;
  key: string | null;
  address: string;
  contentType: string | null;
  contentLength: number | null;
  readBody: (max: number) => Promise<string | null>;
}

export interface AdIngestResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): AdIngestResponse => ({
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  body: JSON.stringify(body),
});

const hashAddress = (a: string) => createHash("sha256").update(`ads-rl:${a}`).digest("base64url").slice(0, 16);

/** Handles one request. `today` is the store-independent UTC day used for the date window. */
export async function handleAdIngestRequest(
  db: Db,
  req: AdIngestRequest,
  limits: AdIngestLimits,
  opts: { now?: Date; demo?: boolean; fetch?: FetchLike } = {},
): Promise<AdIngestResponse> {
  const now = opts.now ?? new Date();
  if (req.method !== "POST") return reply(405, { error: "Use POST." }, { Allow: "POST" });
  const turn = limits.perAddress.take(hashAddress(req.address || "unknown"));
  if (!turn.ok) return reply(429, { error: "Too many requests." }, { "Retry-After": String(turn.retryAfterSec) });
  if (!req.key || !INGEST_KEY_PATTERN.test(req.key)) return reply(401, { error: "Unknown ingest key." });
  const [cfg] = await db
    .select()
    .from(adIngest)
    .where(eq(adIngest.keyHash, hashAdIngestKey(req.key)));
  if (!cfg) return reply(401, { error: "Unknown ingest key." });
  if (opts.demo) return reply(403, { error: "The demo is read-only." });
  const storeTurn = limits.perStore.take(String(cfg.storeId));
  if (!storeTurn.ok) return reply(429, { error: "Too many pushes for this store." }, { "Retry-After": String(storeTurn.retryAfterSec) });
  if (req.contentType && !/^application\/json\b/i.test(req.contentType)) return reply(415, { error: "Send JSON (Content-Type: application/json)." });
  if (req.contentLength !== null && req.contentLength > MAX_INGEST_BODY) return reply(413, { error: "Body too large." });
  const raw = await req.readBody(MAX_INGEST_BODY);
  if (raw === null) return reply(413, { error: "Body too large." });

  const fail = async (status: number, error: string) => {
    await db
      .update(adIngest)
      .set({ lastError: `${now.toISOString().slice(0, 16).replace("T", " ")} UTC: ${error}` })
      .where(eq(adIngest.storeId, cfg.storeId));
    return reply(status, { error });
  };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fail(400, "Not JSON.");
  }
  const read = readIngestPayload(data, now.toISOString().slice(0, 10));
  if (!read.ok) return fail(400, read.error);
  try {
    const stored = await storeCampaignDays(
      db,
      cfg.storeId,
      { channel: "google", source: "script", currency: read.payload.currency, rows: read.rows, note: "Google Ads Script" },
      { fetch: opts.fetch },
    );
    await db
      .update(adIngest)
      .set({ lastPushAt: now, lastPushRows: read.rows.length, lastPushAccount: read.payload.account ?? null, lastError: null })
      .where(eq(adIngest.storeId, cfg.storeId));
    return reply(200, { ok: true, days: stored.days, campaigns: stored.campaigns });
  } catch (err) {
    if (err instanceof MissingRateError) return fail(422, err.message);
    throw err;
  }
}
