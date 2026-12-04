import "server-only";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { adInsights, cogsLedger, connections, customers, orderLines, orders, products, refunds, settings, syncRuns, variants } from "@/db/schema";
import { chunk, excludedSet } from "@/db/upsert";
import { decryptSecret } from "@/lib/secrets";
import { shopifyLedgerEntries } from "@/lib/metrics/cogs";
import { addDays, toDayKey } from "@/lib/metrics/dates";
import { ShopifyClient, type ShopifyCredentials } from "@/lib/shopify/client";
import type { ParsedOrder } from "@/lib/shopify/parse";
import { ORDERS_PAGE_SIZE } from "@/lib/shopify/queries";
import { MetaClient } from "@/lib/meta/client";
import { getPseudonymKey, pseudonymiseOrders } from "@/lib/pseudonym";
import type { ParsedInsight } from "@/lib/meta/parse";
import { convertRow, DailyRates } from "@/lib/metrics/fx-daily";
import { conversionNote, ratesFor } from "@/lib/fx-daily";

/**
 * How far back the first sync reaches. Shopify and Meta use the same window so
 * ROAS and CAC never compare a month of orders with a month of missing ad spend.
 * Shopify only returns orders older than 60 days with the read_all_orders scope.
 */
export const INITIAL_SYNC_DAYS = { shopify: 365, meta: 365 } as const;
/** Shown on Connections when Shopify refused the ship-to address (no protected customer data access to addresses). */
export const ADDRESS_WARNING =
  "Ship-to countries are not readable: Shopify refused the order address to this app. Country-based shipping rules match no order until you request protected customer data access (Address) for the app in the Dev Dashboard, release the version and reconnect.";
/** Re-read this many days of Meta insights each run: attribution keeps changing for a few days. */
const META_RESYNC_DAYS = 3;
/** Meta insights are requested in windows of this many days (ad level × daily rows grow fast). */
const META_WINDOW_DAYS = 7;
/** Re-read orders updated in the last hour before the cursor to cover clock skew. */
const SHOPIFY_OVERLAP_MS = 60 * 60 * 1000;
/** A run "running" for longer than this is considered dead. */
const STALE_RUN_MS = 2 * 60 * 60 * 1000;

type Provider = "shopify" | "meta";
type Connection = typeof connections.$inferSelect;

export interface SyncResult {
  provider: Provider;
  status: "success" | "error" | "skipped";
  records: number;
  message?: string;
}

/** Saves progress so an interrupted first sync resumes where it stopped, and shows it in the sync log. */
type Progress = (records: number, cursor: string | null, note: string) => Promise<void>;

export async function saveOrders(db: Db, storeId: number, page: ParsedOrder[]) {
  if (page.length === 0) return;
  const ids = page.map((p) => p.order.id);
  await db.transaction(async (tx) => {
    // Keep the unit cost each line was first synced with (COGS is frozen at the first sync:
    // a backfill gives past orders today's cost; orders synced later keep their own).
    const previous = await tx
      .select({ id: orderLines.id, unitCost: orderLines.unitCost })
      .from(orderLines)
      .where(and(eq(orderLines.storeId, storeId), inArray(orderLines.orderId, ids)));
    const keptCost = new Map(previous.map((l) => [l.id, l.unitCost]));

    await tx
      .insert(orders)
      .values(page.map((p) => ({ ...p.order, storeId })))
      .onConflictDoUpdate({ target: [orders.storeId, orders.id], set: excludedSet(orders, ["storeId", "id"]) });
    await tx.delete(orderLines).where(and(eq(orderLines.storeId, storeId), inArray(orderLines.orderId, ids)));
    await tx.delete(refunds).where(and(eq(refunds.storeId, storeId), inArray(refunds.orderId, ids)));
    const lines = page.flatMap((p) => p.lines.map((l) => ({ ...l, storeId, unitCost: keptCost.get(l.id) ?? null })));
    for (const part of chunk(lines, 500)) await tx.insert(orderLines).values(part);
    // New lines take today's variant cost; it then stays with the order.
    await tx
      .update(orderLines)
      .set({ unitCost: sql`(select ${variants.unitCost} from ${variants} where ${variants.storeId} = ${orderLines.storeId} and ${variants.id} = ${orderLines.variantId})` })
      .where(and(eq(orderLines.storeId, storeId), inArray(orderLines.orderId, ids), isNull(orderLines.unitCost)));
    const refundRows = page.flatMap((p) => p.refunds.map((x) => ({ ...x, storeId })));
    if (refundRows.length) await tx.insert(refunds).values(refundRows);

    const firstOrders = new Map<string, Date>();
    for (const p of page) {
      if (!p.customer) continue;
      const prev = firstOrders.get(p.customer.id);
      if (!prev || p.customer.firstOrderAt < prev) firstOrders.set(p.customer.id, p.customer.firstOrderAt);
    }
    if (firstOrders.size) {
      await tx
        .insert(customers)
        .values([...firstOrders].map(([id, firstOrderAt]) => ({ storeId, id, firstOrderAt })))
        .onConflictDoUpdate({
          target: [customers.storeId, customers.id],
          set: { firstOrderAt: sql`least(${customers.firstOrderAt}, excluded.first_order_at)` },
        });
    }
  });
}

export async function saveInsights(db: Db, storeId: number, rows: (ParsedInsight & Partial<Record<"currency" | "fxDate" | "fxSource", string | null> & Record<"originalSpend" | "originalValue" | "fxRate", number | null>>)[]) {
  for (const part of chunk(rows, 500)) {
    if (part.length === 0) continue;
    await db
      .insert(adInsights)
      .values(part.map((p) => ({ ...p, storeId })))
      .onConflictDoUpdate({ target: [adInsights.storeId, adInsights.date, adInsights.adId], set: excludedSet(adInsights, ["storeId", "date", "adId"]) });
  }
}

/**
 * Adds Shopify's unit cost to the COGS ledger, dated today, for variants whose cost
 * changed in Shopify since the last sync (or that have no ledger entry yet). Runs
 * before the variants are saved, so the stored cost is still the previous one.
 */
export async function recordShopifyCosts(db: Db, storeId: number, page: { id: string; unitCost: number | null }[], today: string) {
  const ids = page.map((v) => v.id);
  if (!ids.length) return;
  const [previous, ledger] = await Promise.all([
    db.select({ id: variants.id, unitCost: variants.unitCost }).from(variants).where(and(eq(variants.storeId, storeId), inArray(variants.id, ids))),
    db.selectDistinct({ id: cogsLedger.variantId }).from(cogsLedger).where(and(eq(cogsLedger.storeId, storeId), inArray(cogsLedger.variantId, ids))),
  ]);
  const entries = shopifyLedgerEntries(page, new Map(previous.map((p) => [p.id, p.unitCost])), new Set(ledger.map((l) => l.id)), today);
  if (!entries.length) return;
  await db
    .insert(cogsLedger)
    .values(entries.map((e) => ({ ...e, storeId })))
    .onConflictDoUpdate({
      target: [cogsLedger.storeId, cogsLedger.variantId, cogsLedger.effectiveFrom],
      set: { unitCost: sql`excluded.unit_cost` },
      // A cost typed in for today wins over a sync on the same day.
      setWhere: eq(cogsLedger.source, "shopify"),
    });
}

/** Stored Shopify secret: JSON credentials, or a bare access token from older installs. */
export function parseShopifyCredentials(secret: string): ShopifyCredentials {
  if (secret.startsWith("{")) return JSON.parse(secret) as ShopifyCredentials;
  return { accessToken: secret };
}

/**
 * Orders are read oldest-update-first, so after each page every order updated
 * before the newest `updatedAt` seen has been saved: that timestamp is a safe
 * resume point for the next run.
 */
export function shopifySearch(cursor: string | null, now = Date.now()): string {
  return cursor
    ? `updated_at:>='${new Date(new Date(cursor).getTime() - SHOPIFY_OVERLAP_MS).toISOString()}'`
    : `created_at:>='${new Date(now - INITIAL_SYNC_DAYS.shopify * 86_400_000).toISOString()}'`;
}

/**
 * Records the shop's current currency and time zone (Shopify's shop.currencyCode, read on every
 * sync and reconnect). When the currency changed, the Meta connection starts over so its spend is
 * converted into the new currency. Returns the previous currency when it changed.
 */
export async function applyShopCurrency(db: Db, storeId: number, currency: string, timezone: string): Promise<string | null> {
  const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
  await db.insert(settings).values({ id: storeId, currency, timezone }).onConflictDoUpdate({ target: settings.id, set: { currency, timezone } });
  await db.update(connections).set({ currency, timezone }).where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
  if (s && s.currency !== currency) {
    await db.update(connections).set({ cursor: null, lastSyncedAt: null }).where(and(eq(connections.storeId, storeId), eq(connections.provider, "meta")));
    console.info(`[sync] store ${storeId}: Shopify currency changed from ${s.currency} to ${currency}; Meta spend will be read and converted again.`);
    return s.currency;
  }
  return null;
}

export async function syncShopify(db: Db, conn: Connection, progress: Progress, client?: ShopifyClient): Promise<{ records: number; cursor: string | null }> {
  client ??= new ShopifyClient({ shop: conn.account, credentials: parseShopifyCredentials(decryptSecret(conn.encryptedToken)) });
  if (typeof client.shop === "function") {
    const info = await client.shop();
    await applyShopCurrency(db, conn.storeId, info.currencyCode, info.ianaTimezone);
  }

  let records = 0;
  const storeId = conn.storeId;
  const [store] = await db.select({ timezone: settings.timezone }).from(settings).where(eq(settings.id, storeId));
  const today = toDayKey(new Date(), conn.timezone ?? store?.timezone ?? "UTC");
  for await (const page of client.variants()) {
    await recordShopifyCosts(db, storeId, page.map((v) => v.variant), today);
    const productRows = [...new Map(page.map((v) => [v.product.id, { ...v.product, storeId }])).values()];
    await db.insert(products).values(productRows).onConflictDoUpdate({ target: [products.storeId, products.id], set: excludedSet(products, ["storeId", "id"]) });
    await db
      .insert(variants)
      .values(page.map((v) => ({ ...v.variant, storeId })))
      .onConflictDoUpdate({ target: [variants.storeId, variants.id], set: excludedSet(variants, ["storeId", "id"]) });
    records += page.length;
  }
  await progress(records, conn.cursor, `${records} variants`);

  let cursor = conn.cursor;
  let orderCount = 0;
  // Shopify customer IDs never reach the database: they are replaced by keyed hashes first.
  const pseudonymKey = await getPseudonymKey(db, storeId);
  for await (const raw of client.orders(shopifySearch(conn.cursor))) {
    const page = pseudonymiseOrders(raw, pseudonymKey);
    await saveOrders(db, storeId, page);
    records += page.length;
    orderCount += page.length;
    for (const p of page) {
      const updated = p.order.updatedAt.toISOString();
      if (!cursor || updated > cursor) cursor = updated;
    }
    const newest = page.at(-1)?.order.createdAt;
    const smaller =
      client.ordersPageSize < ORDERS_PAGE_SIZE
        ? `; orders page size lowered to ${client.ordersPageSize} to stay under Shopify's query cost limit`
        : "";
    await progress(records, cursor, `${orderCount} orders so far${newest ? ` (up to ${toDayKey(newest)})` : ""}${smaller}`);
  }
  if (client.addressDenied) {
    const [c] = await db.select({ warning: connections.warning }).from(connections).where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
    if (!c?.warning?.includes(ADDRESS_WARNING)) {
      await db
        .update(connections)
        .set({ warning: [c?.warning, ADDRESS_WARNING].filter(Boolean).join(" ") })
        .where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
    }
  }
  return { records, cursor };
}

export async function syncMeta(
  db: Db,
  conn: Connection,
  progress: Progress,
  client?: MetaClient,
  today = toDayKey(new Date()),
): Promise<{ records: number; cursor: string | null }> {
  client ??= new MetaClient({ adAccountId: conn.account, accessToken: decryptSecret(conn.encryptedToken) });
  const since = conn.cursor ? addDays(conn.cursor, -META_RESYNC_DAYS) : addDays(today, -INITIAL_SYNC_DAYS.meta);

  // An ad account in another currency than the store: spend is converted per day at the ECB rate
  // (or a typed-in rate), keeping the original amount, the rate and its date on each row.
  const [store] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, conn.storeId));
  const adCurrency = conn.currency ?? store?.currency ?? null;
  const storeCurrency = store?.currency ?? adCurrency;
  const fx = adCurrency && storeCurrency && adCurrency !== storeCurrency ? await ratesFor(db, adCurrency, storeCurrency) : null;
  // The connection's currency note follows the rates: cleared as soon as a rate exists.
  if (conn.currency && storeCurrency) {
    const { note } = await conversionNote(db, conn.currency, storeCurrency);
    if (note !== conn.warning) await db.update(connections).set({ warning: note }).where(and(eq(connections.storeId, conn.storeId), eq(connections.provider, "meta")));
  }
  const convert = (page: ParsedInsight[]) =>
    adCurrency && storeCurrency ? page.map((r) => convertRow(r, { amount: "spend", value: "purchaseValue" }, adCurrency, storeCurrency, fx?.rates ?? new DailyRates([]), fx?.typed)) : page;

  let records = 0;
  let cursor = conn.cursor;
  for (let from = since; from <= today; from = addDays(from, META_WINDOW_DAYS)) {
    const to = addDays(from, META_WINDOW_DAYS - 1) < today ? addDays(from, META_WINDOW_DAYS - 1) : today;
    for await (const page of client.insights(from, to)) {
      await saveInsights(db, conn.storeId, convert(page));
      records += page.length;
    }
    // The cursor is the last day fully read; never move it backwards.
    if (!cursor || to > cursor) cursor = to;
    await progress(records, cursor, `ad data up to ${to}`);
  }
  return { records, cursor };
}

const SYNCERS: Record<Provider, (db: Db, conn: Connection, progress: Progress) => Promise<{ records: number; cursor: string | null }>> = {
  shopify: (db, conn, progress) => syncShopify(db, conn, progress),
  meta: (db, conn, progress) => syncMeta(db, conn, progress),
};

/** Syncs every connected provider of one store and records each run in that store's sync log. */
export async function runSync(db: Db, storeId: number, trigger: "manual" | "cron" = "manual"): Promise<SyncResult[]> {
  // Shopify first: it records the store's current currency, which the Meta sync converts into.
  const conns = (await db.select().from(connections).where(eq(connections.storeId, storeId))).sort((a, b) => (a.provider === "shopify" ? 0 : 1) - (b.provider === "shopify" ? 0 : 1));
  const results: SyncResult[] = [];

  for (const conn of conns) {
    const provider = conn.provider as Provider;
    const [running] = await db
      .select()
      .from(syncRuns)
      .where(
        and(
          eq(syncRuns.storeId, storeId),
          eq(syncRuns.provider, provider),
          eq(syncRuns.status, "running"),
          gt(syncRuns.startedAt, new Date(Date.now() - STALE_RUN_MS)),
        ),
      )
      .orderBy(desc(syncRuns.startedAt))
      .limit(1);
    if (running) {
      results.push({ provider, status: "skipped", records: 0, message: "A sync is already running" });
      continue;
    }

    const [run] = await db.insert(syncRuns).values({ storeId, provider, trigger, status: "running" }).returning();
    const thisConnection = and(eq(connections.storeId, storeId), eq(connections.provider, provider));
    const progress: Progress = async (records, cursor, note) => {
      await db.update(connections).set({ cursor }).where(thisConnection);
      await db.update(syncRuns).set({ records, message: `In progress: ${note}` }).where(eq(syncRuns.id, run!.id));
    };
    try {
      const { records, cursor } = await SYNCERS[provider](db, conn, progress);
      await db.update(connections).set({ cursor, lastSyncedAt: new Date() }).where(thisConnection);
      await db
        .update(syncRuns)
        .set({ status: "success", records, finishedAt: new Date(), message: null })
        .where(eq(syncRuns.id, run!.id));
      results.push({ provider, status: "success", records });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const [latest] = await db.select({ records: syncRuns.records }).from(syncRuns).where(eq(syncRuns.id, run!.id));
      const kept = latest?.records ? ` Progress so far (${latest.records} records) is saved; the next sync continues from there.` : "";
      await db.update(syncRuns).set({ status: "error", finishedAt: new Date(), message: `${message}${kept}` }).where(eq(syncRuns.id, run!.id));
      results.push({ provider, status: "error", records: 0, message });
    }
  }
  return results;
}
