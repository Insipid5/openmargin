import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { connections, fxDaily, settings } from "@/db/schema";
import { chunk } from "@/db/upsert";
import { DailyRates, parseEcbHistory, type TypedRates } from "@/lib/metrics/fx-daily";
import { safeFetch } from "@/lib/outbound";
import type { FetchLike } from "@/lib/http";
import { readInstance } from "@/lib/fx";

/*
 * Daily ECB rates for converting ad spend into the store's currency. Fetched through safeFetch,
 * restricted to the ECB host (https only, no redirects, no private addresses, 1 MB cap).
 */

export const ECB_HIST_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";
const REFETCH_MS = 12 * 60 * 60 * 1000;
const globalForFx = globalThis as unknown as { __fxHistFetchedAt?: number };

export async function saveDailyRates(db: Db, days: { day: string; perEur: Record<string, number> }[], source: "ecb" | "manual" = "ecb") {
  const rows = days.flatMap((d) => Object.entries(d.perEur).filter(([c]) => c !== "EUR").map(([currency, perEur]) => ({ day: d.day, currency, perEur, source })));
  for (const part of chunk(rows, 1000)) {
    await db
      .insert(fxDaily)
      .values(part)
      .onConflictDoUpdate({
        target: [fxDaily.day, fxDaily.currency],
        set: { perEur: sql`excluded.per_eur`, source: sql`excluded.source` },
        // A typed-in rate is never overwritten by the ECB.
        setWhere: source === "ecb" ? sql`${fxDaily.source} = 'ecb'` : undefined,
      });
  }
  return rows.length;
}

/** Fetches the ECB's last 90 days (at most every 12 hours per process). */
export async function fetchEcbHistory(db: Db, fetch: FetchLike = safeFetch({ allowHosts: ["www.ecb.europa.eu"] }), now = Date.now()): Promise<number> {
  if (globalForFx.__fxHistFetchedAt && now - globalForFx.__fxHistFetchedAt < REFETCH_MS) return 0;
  const res = await fetch(ECB_HIST_URL, { headers: { Accept: "application/xml" } });
  if (!res.ok) throw new Error(`The ECB answered ${res.status}.`);
  const days = parseEcbHistory(await res.text());
  globalForFx.__fxHistFetchedAt = now;
  return saveDailyRates(db, days);
}

export async function loadDailyRates(db: Db): Promise<DailyRates> {
  const rows = await db.select().from(fxDaily);
  return new DailyRates(rows);
}

/** The typed-in rates from Stores › Exchange rates, the last fallback. */
export async function typedRates(db: Db): Promise<TypedRates | undefined> {
  const i = await readInstance(db);
  return i.fxBase ? { base: i.fxBase, rates: i.fxRates } : undefined;
}

/**
 * Rates for converting `from` into `to`, refreshed from the ECB when needed. A failed fetch is
 * not fatal: older stored or typed-in rates may still cover the days.
 */
export async function ratesFor(db: Db, from: string, to: string, fetch?: FetchLike): Promise<{ rates: DailyRates; typed?: TypedRates; fetchError?: string }> {
  let fetchError: string | undefined;
  if (from !== to) {
    try {
      await fetchEcbHistory(db, fetch);
    } catch (err) {
      fetchError = err instanceof Error ? err.message : String(err);
      console.warn("[fx] could not fetch ECB rates:", fetchError);
    }
  }
  return { rates: await loadDailyRates(db), typed: await typedRates(db), fetchError };
}

/**
 * What the Meta connection says about its currency: a note when spend is converted, a warning when no
 * rate exists. Recomputed on every Meta sync and whenever rates are saved, so a warning goes away as
 * soon as a rate is typed in.
 */
/** How the "no exchange rate" message starts (also the Meta sync's error for it). */
export const NO_RATE_PREFIX = "The ad account spends in";
/** A sync-log message about a missing rate (the Meta sync's MissingRateError, or the note). */
export const isMissingRateMessage = (m: string | null | undefined) => Boolean(m && (m.startsWith("No exchange rate from") || (m.startsWith(NO_RATE_PREFIX) && m.includes("no exchange rate"))));

export async function conversionNote(
  db: Db,
  adCurrency: string,
  storeCurrency: string,
  fetch?: FetchLike,
  opts: { offline?: boolean } = {},
): Promise<{ note: string | null; missing: boolean }> {
  if (adCurrency === storeCurrency) return { note: null, missing: false };
  // Offline (the Connections page): only the rates already saved, no ECB request on a page view.
  const { rates, typed } = opts.offline ? { rates: await loadDailyRates(db), typed: await typedRates(db) } : await ratesFor(db, adCurrency, storeCurrency, fetch);
  const today = new Date().toISOString().slice(0, 10);
  if (!rates.conversion(today, adCurrency, storeCurrency, typed)) {
    return {
      missing: true,
      note: `The ad account spends in ${adCurrency} and the store reports in ${storeCurrency}, and there is no exchange rate between them (the European Central Bank does not quote one of them). Type a rate for the currency it does not quote under Stores & currency (exchange rates); until then the Meta sync stops with this message.`,
    };
  }
  return {
    missing: false,
    note: `The ad account spends in ${adCurrency}; spend is converted into ${storeCurrency} at the European Central Bank's rate of each day (typed-in rates where the ECB has none), and the original amounts are kept.`,
  };
}

/**
 * Rewrites the currency note of every Meta connection (after rates or a store currency changed, and
 * after the scheduled ECB fetch). It needs no Meta request, so it also works while the token is invalid.
 */
export async function refreshConversionNotes(db: Db, fetch?: FetchLike): Promise<void> {
  const metas = await db
    .select({ storeId: connections.storeId, currency: connections.currency, storeCurrency: settings.currency })
    .from(connections)
    .innerJoin(settings, eq(settings.id, connections.storeId))
    .where(and(eq(connections.provider, "meta"), isNotNull(connections.currency)));
  for (const m of metas) {
    const { note } = await conversionNote(db, m.currency!, m.storeCurrency, fetch);
    await db.update(connections).set({ warning: note }).where(and(eq(connections.storeId, m.storeId), eq(connections.provider, "meta")));
  }
}
