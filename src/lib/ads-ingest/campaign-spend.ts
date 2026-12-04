import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { adCampaignSpend, manualAdSpend, settings, type ManualChannel } from "@/db/schema";
import { chunk } from "@/db/upsert";
import { ratesFor } from "@/lib/fx-daily";
import { convertRow, DailyRates } from "@/lib/metrics/fx-daily";
import type { FetchLike } from "@/lib/http";

/** One day of one campaign, in the currency the platform reported. */
export interface CampaignDay {
  date: string;
  campaignId: string;
  campaignName: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Stores campaign days for one channel and makes the channel's day totals in manual_ad_spend match.
 * Every day present in `rows` is replaced as a whole (campaigns no longer sent are removed), so
 * sending the same days again changes nothing and never adds. Amounts in another currency than
 * the store's are converted per day like any other ad spend (ECB, else typed-in rates).
 */
export async function storeCampaignDays(
  db: Db,
  storeId: number,
  input: { channel: ManualChannel; source: "script" | "file"; currency: string | null; rows: CampaignDay[]; note: string },
  deps: { fetch?: FetchLike } = {},
): Promise<{ days: number; campaigns: number }> {
  if (!input.rows.length) return { days: 0, campaigns: 0 };
  const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
  const to = s?.currency ?? input.currency ?? "USD";
  const from = input.currency ?? to;
  const fx = from !== to ? await ratesFor(db, from, to, deps.fetch) : null;

  // Same campaign twice on one day (a report split by network or device): added together.
  const merged = new Map<string, CampaignDay>();
  for (const r of input.rows) {
    const k = `${r.date}|${r.campaignId}`;
    const p = merged.get(k);
    merged.set(
      k,
      p
        ? {
            ...p,
            spend: r2(p.spend + r.spend),
            impressions: p.impressions + r.impressions,
            clicks: p.clicks + r.clicks,
            conversions: r2(p.conversions + r.conversions),
            conversionValue: r2(p.conversionValue + r.conversionValue),
          }
        : { ...r, spend: r2(r.spend), conversions: r2(r.conversions), conversionValue: r2(r.conversionValue) },
    );
  }
  const converted = [...merged.values()].map((r) =>
    convertRow({ ...r }, { amount: "spend", value: "conversionValue" }, from, to, fx?.rates ?? new DailyRates([]), fx?.typed),
  );
  const days = [...new Set(converted.map((r) => r.date))].sort();
  const now = new Date();

  await db.transaction(async (tx) => {
    for (const part of chunk(days, 500)) {
      await tx
        .delete(adCampaignSpend)
        .where(and(eq(adCampaignSpend.storeId, storeId), eq(adCampaignSpend.channel, input.channel), inArray(adCampaignSpend.date, part)));
    }
    for (const part of chunk(converted, 500)) {
      await tx.insert(adCampaignSpend).values(part.map((r) => ({ ...r, storeId, channel: input.channel, source: input.source, updatedAt: now })));
    }
    const totals = new Map<
      string,
      { spend: number; conversions: number; value: number; originalSpend: number | null; originalValue: number | null; fx: (typeof converted)[number] }
    >();
    for (const r of converted) {
      const t = totals.get(r.date) ?? {
        spend: 0,
        conversions: 0,
        value: 0,
        originalSpend: r.originalSpend === null ? null : 0,
        originalValue: r.originalValue === null ? null : 0,
        fx: r,
      };
      t.spend = r2(t.spend + r.spend);
      t.conversions = r2(t.conversions + r.conversions);
      t.value = r2(t.value + r.conversionValue);
      if (t.originalSpend !== null) t.originalSpend = r2(t.originalSpend + (r.originalSpend ?? 0));
      if (t.originalValue !== null) t.originalValue = r2(t.originalValue + (r.originalValue ?? 0));
      totals.set(r.date, t);
    }
    const dayRows = [...totals.entries()].map(([date, t]) => ({
      storeId,
      date,
      channel: input.channel,
      spend: t.spend,
      conversions: t.conversions,
      conversionValue: t.value,
      note: input.note,
      currency: t.fx.currency,
      originalSpend: t.originalSpend,
      originalValue: t.originalValue,
      fxRate: t.fx.fxRate,
      fxDate: t.fx.fxDate,
      fxSource: t.fx.fxSource,
      updatedAt: now,
    }));
    for (const part of chunk(dayRows, 500)) {
      await tx
        .insert(manualAdSpend)
        .values(part)
        .onConflictDoUpdate({
          target: [manualAdSpend.storeId, manualAdSpend.date, manualAdSpend.channel],
          set: {
            spend: sql`excluded.spend`,
            conversions: sql`excluded.conversions`,
            conversionValue: sql`excluded.conversion_value`,
            note: sql`excluded.note`,
            currency: sql`excluded.currency`,
            originalSpend: sql`excluded.original_spend`,
            originalValue: sql`excluded.original_value`,
            fxRate: sql`excluded.fx_rate`,
            fxDate: sql`excluded.fx_date`,
            fxSource: sql`excluded.fx_source`,
            updatedAt: now,
          },
        });
    }
  });
  return { days: days.length, campaigns: converted.length };
}
