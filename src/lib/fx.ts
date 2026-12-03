import "server-only";
import { eq, isNotNull } from "drizzle-orm";
import { cache } from "react";
import type { Db } from "@/db";
import { getDb } from "@/db";
import { connections, instance, settings } from "@/db/schema";
import { crossRates, parseEcbDaily, type FxTable } from "@/lib/metrics/combine";
import { safeFetch } from "@/lib/outbound";
import type { FetchLike } from "@/lib/http";

/*
 * Exchange rates for the combined "All stores" view. Typed in by the owner, or,
 * when switched on, the European Central Bank's daily reference rates fetched by
 * the cron route. The fetch goes through safeFetch, restricted to the ECB host:
 * https only, no redirects, no private addresses, 1 MB cap, 15 s timeout.
 */

export const ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const ECB_HOSTS = ["www.ecb.europa.eu"];
/** The ECB publishes once per working day around 16:00 CET; checking every 12 hours is plenty. */
const REFETCH_MS = 12 * 60 * 60 * 1000;

export type InstanceSettings = typeof instance.$inferSelect;

export async function readInstance(db: Db): Promise<InstanceSettings> {
  const [row] = await db.select().from(instance).where(eq(instance.id, 1));
  if (row) return row;
  await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
  return (await db.select().from(instance).where(eq(instance.id, 1)))[0]!;
}

/** Install-wide settings (reporting currency, rates, default theme). Not secret; callers check access to what they show. */
export const getInstance = cache(async (): Promise<InstanceSettings> => readInstance(await getDb()));

export function fxTable(i: InstanceSettings): FxTable {
  return { base: i.fxBase, rates: i.fxRates };
}

/** Currencies of every store (from their settings) and of their ad accounts, so a rate can be typed in for each. */
export async function storeCurrencies(db: Db): Promise<string[]> {
  const rows = await db.selectDistinct({ c: settings.currency }).from(settings);
  const ads = await db.selectDistinct({ c: connections.currency }).from(connections).where(isNotNull(connections.currency));
  return [...new Set([...rows.map((r) => r.c), ...ads.map((r) => r.c!)])].sort();
}

/** Fetches the ECB daily rates and stores the cross rates into the reporting currency for every store currency. */
export async function refreshEcbRates(db: Db, fetch: FetchLike = safeFetch({ allowHosts: ECB_HOSTS })): Promise<{ date: string; rates: Record<string, number>; missing: string[] }> {
  const res = await fetch(ECB_DAILY_URL, { headers: { Accept: "application/xml" } });
  if (!res.ok) throw new Error(`The ECB answered ${res.status}.`);
  const { date, perEur } = parseEcbDaily(await res.text());
  // Also kept per day, for converting ad spend in other currencies.
  await (await import("@/lib/fx-daily")).saveDailyRates(db, [{ day: date, perEur }]);
  const inst = await readInstance(db);
  const currencies = await storeCurrencies(db);
  const fetched = crossRates(perEur, inst.reportingCurrency, currencies);
  if (!perEur[inst.reportingCurrency]) throw new Error(`The ECB does not quote ${inst.reportingCurrency}. Type the rates in instead.`);
  // Keep typed-in rates for currencies the ECB does not quote.
  const kept = inst.fxBase === inst.reportingCurrency ? inst.fxRates : {};
  const rates = { ...kept, ...fetched };
  await db.update(instance).set({ fxRates: rates, fxBase: inst.reportingCurrency, fxSource: "ecb", fxDate: date, fxFetchedAt: new Date(), updatedAt: new Date() }).where(eq(instance.id, 1));
  const missing = currencies.filter((c) => c !== inst.reportingCurrency && !(c in rates));
  return { date, rates, missing };
}

/** From the cron route: refreshes the rates when automatic rates are on and the last fetch is old. */
export async function scheduledFxRefresh(db: Db, now = Date.now()) {
  const inst = await readInstance(db);
  if (!inst.fxAuto) return { status: "skipped" as const, reason: "Automatic rates are off." };
  if (inst.fxFetchedAt && now - inst.fxFetchedAt.getTime() < REFETCH_MS && inst.fxBase === inst.reportingCurrency) {
    return { status: "skipped" as const, reason: "Fetched recently." };
  }
  const r = await refreshEcbRates(db);
  // New rates can clear (or raise) a Meta connection's "no exchange rate" warning without a sync.
  await (await import("@/lib/fx-daily")).refreshConversionNotes(db).catch((err) => console.warn("[fx] could not refresh currency notes:", err instanceof Error ? err.message : err));
  return { status: "updated" as const, date: r.date };
}
