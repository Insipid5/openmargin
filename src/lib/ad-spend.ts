import { MANUAL_CHANNELS, type ManualChannel } from "@/db/schema";
import { isDayKey } from "@/lib/metrics/dates";
import type { AdFact, DayKey } from "@/lib/metrics/types";

export { MANUAL_CHANNELS, type ManualChannel };

export const CHANNEL_LABEL: Record<ManualChannel | "meta", string> = {
  meta: "Meta",
  google: "Google Ads",
  tiktok: "TikTok Ads",
  bing: "Microsoft (Bing) Ads",
  pinterest: "Pinterest Ads",
  other: "Other",
};

const ALIASES: Record<string, ManualChannel> = {
  google: "google",
  google_ads: "google",
  adwords: "google",
  youtube: "google",
  tiktok: "tiktok",
  tiktok_ads: "tiktok",
  bing: "bing",
  bing_ads: "bing",
  microsoft: "bing",
  microsoft_ads: "bing",
  pinterest: "pinterest",
  pinterest_ads: "pinterest",
  other: "other",
};

export function parseChannel(value: string): ManualChannel | null {
  return ALIASES[value.trim().toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "")] ?? null;
}

export interface ManualSpendRow {
  date: DayKey;
  channel: ManualChannel;
  spend: number;
  conversions: number | null;
  conversionValue: number | null;
}

const num = (v: string | undefined) => {
  const t = (v ?? "").trim().replace(/[^\d.-]/g, "");
  return t === "" ? null : Number(t);
};

/**
 * Validates CSV records for the ad spend import: date, channel, spend, and optional
 * conversions and conversion_value. A channel column can be left out when every row is
 * for `defaultChannel`. Rows for the same day and channel are added together.
 */
export function readSpendRecords(records: readonly Record<string, string>[], defaultChannel?: ManualChannel): { rows: ManualSpendRow[]; errors: string[] } {
  const merged = new Map<string, ManualSpendRow>();
  const errors: string[] = [];
  records.forEach((r, i) => {
    const line = i + 2;
    const date = (r.date ?? r.day ?? "").trim();
    const channel = r.channel ? parseChannel(r.channel) : (defaultChannel ?? null);
    const spend = num(r.spend ?? r.cost ?? r.amount);
    const conversions = num(r.conversions ?? r.purchases);
    const conversionValue = num(r.conversion_value ?? r.value ?? r.revenue);
    if (!isDayKey(date)) return void errors.push(`Line ${line}: date must look like 2026-01-31.`);
    if (!channel) return void errors.push(`Line ${line}: channel must be one of ${MANUAL_CHANNELS.join(", ")}.`);
    if (spend === null || !Number.isFinite(spend) || spend < 0) return void errors.push(`Line ${line}: spend must be a number of 0 or more.`);
    if (conversions !== null && (!Number.isFinite(conversions) || conversions < 0)) return void errors.push(`Line ${line}: conversions must be 0 or more.`);
    if (conversionValue !== null && (!Number.isFinite(conversionValue) || conversionValue < 0))
      return void errors.push(`Line ${line}: conversion_value must be 0 or more.`);
    const key = `${date}|${channel}`;
    const prev = merged.get(key);
    const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
    merged.set(key, {
      date,
      channel,
      spend: Math.round(((prev?.spend ?? 0) + spend) * 100) / 100,
      conversions: add(prev?.conversions ?? null, conversions),
      conversionValue: add(prev?.conversionValue ?? null, conversionValue),
    });
  });
  return { rows: [...merged.values()], errors };
}

/** Manual spend as ad facts: one "campaign" per channel, so it flows into MER, CAC and the Ads table. */
export function manualToAdFacts(rows: readonly ManualSpendRow[]): AdFact[] {
  return rows.map((r) => {
    const id = `manual:${r.channel}`;
    const name = `${CHANNEL_LABEL[r.channel]} (manual)`;
    return {
      day: r.date,
      channel: r.channel,
      campaignId: id,
      campaignName: name,
      adsetId: id,
      adsetName: name,
      adId: id,
      adName: name,
      spend: r.spend,
      impressions: 0,
      clicks: 0,
      purchases: r.conversions ?? 0,
      purchaseValue: r.conversionValue ?? 0,
    };
  });
}
