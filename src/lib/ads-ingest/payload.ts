/**
 * What the generated Google Ads Script sends to /api/ingest/ads. Client-safe (no server imports):
 * the same schema is used by the tests and documented in docs/google-tiktok.md.
 */
import { z } from "zod";
import { addDays, isDayKey } from "@/lib/metrics/dates";
import type { CampaignDay } from "./campaign-spend";

/** Largest accepted body. 31 days × 150 campaigns of JSON is about 1 MB; the script sends 8 days. */
export const MAX_INGEST_BODY = 1_000_000;
/** Most campaign days in one push. */
export const MAX_INGEST_ROWS = 5_000;
/** Days in the past a push may write (the script sends the last 8; a one-off backfill can send more). */
export const MAX_INGEST_AGE_DAYS = 400;
export const INGEST_KEY_PATTERN = /^omi_[A-Za-z0-9_-]{32}$/;

const money = z.number().finite().min(0).max(1e9);
const count = z.number().finite().min(0).max(1e12);

const row = z.object({
  date: z.string().refine(isDayKey, "date must be YYYY-MM-DD"),
  campaignId: z.string().trim().min(1).max(64),
  campaign: z.string().trim().min(1).max(256),
  cost: money,
  clicks: count.optional().default(0),
  impressions: count.optional().default(0),
  conversions: count.optional().default(0),
  value: money.optional().default(0),
});

export const ingestPayload = z.object({
  v: z.literal(1),
  source: z.literal("google_ads_script"),
  /** Ad account id as Google shows it (123-456-7890), for display only. */
  account: z.string().trim().max(64).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/, "currency must be a three-letter code"),
  rows: z.array(row).max(MAX_INGEST_ROWS),
});

export type IngestPayload = z.infer<typeof ingestPayload>;

/**
 * Validates a parsed body: the shape, then that no day is in the future (one day of slack for
 * time zones) or older than MAX_INGEST_AGE_DAYS. Returns campaign days or the first problem.
 */
export function readIngestPayload(data: unknown, today: string): { ok: true; payload: IngestPayload; rows: CampaignDay[] } | { ok: false; error: string } {
  const parsed = ingestPayload.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `Invalid payload: ${issue?.path.join(".") || "body"} ${issue?.message ?? ""}`.trim() };
  }
  const latest = addDays(today, 1);
  const earliest = addDays(today, -MAX_INGEST_AGE_DAYS);
  for (const r of parsed.data.rows) {
    if (r.date > latest) return { ok: false, error: `Invalid payload: ${r.date} is in the future.` };
    if (r.date < earliest) return { ok: false, error: `Invalid payload: ${r.date} is more than ${MAX_INGEST_AGE_DAYS} days ago.` };
  }
  return {
    ok: true,
    payload: parsed.data,
    rows: parsed.data.rows.map((r) => ({
      date: r.date,
      campaignId: r.campaignId,
      campaignName: r.campaign,
      spend: r.cost,
      impressions: Math.round(r.impressions),
      clicks: Math.round(r.clicks),
      conversions: r.conversions,
      conversionValue: r.value,
    })),
  };
}
