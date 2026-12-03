import "server-only";
import { and, count, eq, gte, inArray, lt, min, or } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { connections, orders, pixelEvents, pixelSettings, type PixelSettings } from "@/db/schema";
import { listOrders, loadPeriodFacts, settingsFor } from "@/lib/data";
import { addDays, toDayKey, type AdChannel, type DateRange } from "@/lib/metrics";
import { dailyCapHit, generateIngestKey, refusedOrigins } from "@/lib/pixel/ingest";
import { normalizeOrigin } from "@/lib/pixel/event";
import { currentStoreId } from "@/lib/stores";
import { attributionReport, buildJourneys, type AttributionOrder, type MetaCampaignSpend, type PixelEventRow } from "./report";
import type { Model } from "./models";

/*
 * Loaders for pixel attribution. Like src/lib/data.ts, each starts with currentStoreId(),
 * which requires a viewer and returns only a store that viewer may see.
 */

export const DEFAULT_LOOKBACK = 30;
export const MAX_LOOKBACK = 90;

/** The pixel settings of a store, created with a fresh key (and the Shopify shop as the first allowed origin) on first use. */
export async function pixelSettingsFor(db: Db, storeId: number): Promise<PixelSettings> {
  const [row] = await db.select().from(pixelSettings).where(eq(pixelSettings.storeId, storeId));
  if (row) return row;
  const [shop] = await db
    .select({ account: connections.account })
    .from(connections)
    .where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
  const origin = shop ? normalizeOrigin(shop.account) : null;
  const [created] = await db
    .insert(pixelSettings)
    .values({ storeId, ingestKey: generateIngestKey(), allowedOrigins: origin ? [origin] : [] })
    .onConflictDoNothing()
    .returning();
  return created ?? (await db.select().from(pixelSettings).where(eq(pixelSettings.storeId, storeId)))[0]!;
}

export async function getPixelSettings(): Promise<PixelSettings> {
  return pixelSettingsFor(await getDb(), await currentStoreId());
}

export interface PixelHealth {
  lastEventAt: Date | null;
  firstEventAt: Date | null;
  last24h: Record<string, number>;
  total24h: number;
  refused: { origin: string; count: number; lastAt: Date }[];
  allowedOrigins: string[];
  /** UTC day on which the store's daily event cap (PIXEL_DAILY_CAP) was reached, if recent. */
  dailyCapHit: string | null;
}

export async function pixelHealth(): Promise<PixelHealth> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const cfg = await pixelSettingsFor(db, storeId);
  const since = new Date(Date.now() - 86_400_000);
  const [byName, [first]] = await Promise.all([
    db
      .select({ name: pixelEvents.name, n: count() })
      .from(pixelEvents)
      .where(and(eq(pixelEvents.storeId, storeId), gte(pixelEvents.at, since)))
      .groupBy(pixelEvents.name),
    db.select({ first: min(pixelEvents.at) }).from(pixelEvents).where(eq(pixelEvents.storeId, storeId)),
  ]);
  const last24h = Object.fromEntries(byName.map((r) => [r.name, Number(r.n)]));
  return {
    lastEventAt: cfg.lastEventAt,
    firstEventAt: first?.first ?? null,
    last24h,
    total24h: Object.values(last24h).reduce((s, n) => s + n, 0),
    refused: refusedOrigins(storeId),
    allowedOrigins: cfg.allowedOrigins,
    dailyCapHit: dailyCapHit(storeId),
  };
}

const EVENT_COLUMNS = {
  at: pixelEvents.at,
  name: pixelEvents.name,
  visitor: pixelEvents.visitor,
  client: pixelEvents.client,
  path: pixelEvents.path,
  referrerHost: pixelEvents.referrerHost,
  utmSource: pixelEvents.utmSource,
  utmMedium: pixelEvents.utmMedium,
  utmCampaign: pixelEvents.utmCampaign,
  utmContent: pixelEvents.utmContent,
  utmTerm: pixelEvents.utmTerm,
  clickId: pixelEvents.clickId,
  orderId: pixelEvents.orderId,
};

type EventSelect = { [K in keyof typeof EVENT_COLUMNS]: unknown } & { at: Date; visitor: string; client: string | null };
const toRow = (e: EventSelect): PixelEventRow => ({ ...(e as unknown as PixelEventRow), at: e.at.getTime() });

/** Orders of the range as attribution input. */
async function attributionOrders(range: DateRange): Promise<(AttributionOrder & { day?: string })[]> {
  const rows = await listOrders(range, Number.MAX_SAFE_INTEGER);
  return rows.map((o) => ({ id: o.id, name: o.name, createdAt: o.createdAt.getTime(), revenue: o.sales, profit: o.contribution }));
}

function spendOf(ads: Awaited<ReturnType<typeof loadPeriodFacts>>["current"]["ads"]) {
  const byChannel: Partial<Record<AdChannel, number>> = {};
  const meta = new Map<string, MetaCampaignSpend>();
  for (const a of ads) {
    const ch = a.channel ?? "meta";
    byChannel[ch] = (byChannel[ch] ?? 0) + a.spend;
    if (ch !== "meta") continue;
    const m = meta.get(a.campaignId) ?? { id: a.campaignId, name: a.campaignName, spend: 0, purchaseValue: 0, purchases: 0 };
    m.spend += a.spend;
    m.purchaseValue += a.purchaseValue;
    m.purchases += a.purchases;
    meta.set(a.campaignId, m);
  }
  for (const k of Object.keys(byChannel) as AdChannel[]) byChannel[k] = Math.round(byChannel[k]! * 100) / 100;
  return { byChannel, metaCampaigns: [...meta.values()].map((m) => ({ ...m, spend: Math.round(m.spend * 100) / 100, purchaseValue: Math.round(m.purchaseValue * 100) / 100 })) };
}

export function clampLookback(n: unknown, fallback = DEFAULT_LOOKBACK): number {
  const v = Number(n);
  return Number.isInteger(v) && v >= 1 && v <= MAX_LOOKBACK ? v : fallback;
}

/** The attribution report for a range and model, with the store's lookback window unless one is given. */
export async function loadAttribution(range: DateRange, model: Model, lookbackDays?: number) {
  const storeId = await currentStoreId();
  const db = await getDb();
  const cfg = await pixelSettingsFor(db, storeId);
  const lookback = clampLookback(lookbackDays, cfg.lookbackDays);
  const [orderRows, facts] = await Promise.all([attributionOrders(range), loadPeriodFacts(range)]);
  const lo = new Date(`${addDays(range.from, -1 - lookback)}T00:00:00Z`);
  const hi = new Date(`${addDays(range.to, 2)}T00:00:00Z`);
  const events = (
    await db
      .select(EVENT_COLUMNS)
      .from(pixelEvents)
      .where(and(eq(pixelEvents.storeId, storeId), gte(pixelEvents.at, lo), lt(pixelEvents.at, hi)))
  ).map(toRow);
  const journeys = buildJourneys(orderRows, events, lookback);
  const report = attributionReport(orderRows, journeys, model, spendOf(facts.current.ads), lookback);
  // Match rate only over orders placed after the pixel's first event: older orders could not match.
  const [first] = await db.select({ first: min(pixelEvents.at) }).from(pixelEvents).where(eq(pixelEvents.storeId, storeId));
  const since = first?.first?.getTime() ?? null;
  const eligible = since === null ? [] : orderRows.filter((o) => o.createdAt >= since);
  const eligibleMatched = eligible.filter((o) => journeys.has(o.id)).length;
  const sessions = new Set<string>();
  for (const j of journeys.values()) for (const t of j.touchpoints) sessions.add(`${t.start}:${t.landingPath}`);
  return {
    report,
    currency: facts.settings.currency,
    pixel: cfg,
    events: events.length,
    matchRate: eligible.length ? eligibleMatched / eligible.length : null,
    eligibleOrders: eligible.length,
    avgTouchpoints: journeys.size ? [...journeys.values()].reduce((s, j) => s + j.touchpoints.length, 0) / journeys.size : null,
  };
}

/** A Shopify order id (number or gid) or order name (#1001) to the stored order id of the current store. */
export async function resolveOrderId(raw: string): Promise<string | null> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const s = raw.trim();
  const candidates = /^\d{1,20}$/.test(s) ? [`gid://shopify/Order/${s}`, `#${s}`] : s.startsWith("gid://") ? [s] : [s.startsWith("#") ? s : `#${s}`];
  const [hit] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), or(inArray(orders.id, candidates), inArray(orders.name, candidates))))
    .limit(1);
  return hit?.id ?? null;
}

/** The pixel journey of one order, or null when the pixel did not see it being placed. */
export async function loadOrderJourney(orderId: string) {
  const storeId = await currentStoreId();
  const db = await getDb();
  const cfg = await pixelSettingsFor(db, storeId);
  const [conv] = await db
    .select(EVENT_COLUMNS)
    .from(pixelEvents)
    .where(and(eq(pixelEvents.storeId, storeId), eq(pixelEvents.orderId, orderId), eq(pixelEvents.name, "checkout_completed")))
    .orderBy(pixelEvents.at)
    .limit(1);
  if (!conv) return { journey: null, lookbackDays: cfg.lookbackDays };
  const lo = new Date(conv.at.getTime() - cfg.lookbackDays * 86_400_000 - 3_600_000);
  const hi = new Date(conv.at.getTime() + 3_600_000);
  const window = and(eq(pixelEvents.storeId, storeId), gte(pixelEvents.at, lo), lt(pixelEvents.at, hi));
  // The browser's events, by visitor id or Shopify client id, followed one step further.
  let visitors = [conv.visitor];
  let clients = conv.client ? [conv.client] : [];
  let rows: EventSelect[] = [];
  for (let round = 0; round < 2; round++) {
    const idMatch = clients.length ? or(inArray(pixelEvents.visitor, visitors), inArray(pixelEvents.client, clients)) : inArray(pixelEvents.visitor, visitors);
    rows = await db.select(EVENT_COLUMNS).from(pixelEvents).where(and(window, idMatch)).limit(5000);
    visitors = [...new Set(rows.map((r) => r.visitor))].slice(0, 50);
    clients = [...new Set(rows.map((r) => r.client).filter((c): c is string => Boolean(c)))].slice(0, 50);
  }
  const [placed] = await db.select({ createdAt: orders.createdAt }).from(orders).where(and(eq(orders.storeId, storeId), eq(orders.id, orderId)));
  const day = placed ? toDayKey(placed.createdAt, (await settingsFor(storeId)).timezone) : null;
  const order = day ? (await listOrders({ from: day, to: day }, Number.MAX_SAFE_INTEGER)).find((o) => o.id === orderId) : undefined;
  const input: AttributionOrder = { id: orderId, name: order?.name ?? orderId, createdAt: conv.at.getTime(), revenue: order?.sales ?? 0, profit: order?.contribution ?? 0 };
  const journey = buildJourneys([input], rows.map(toRow), cfg.lookbackDays).get(orderId) ?? null;
  return { journey, lookbackDays: cfg.lookbackDays };
}
