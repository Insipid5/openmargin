import "server-only";
import { and, eq, inArray, isNotNull, lt, notExists, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as t from "@/db/schema";
import { getPseudonymKey, pseudonymiseCustomerId, shopifyCustomerGid } from "@/lib/pseudonym";

/*
 * Deletion and retention (GDPR Art. 5(1)(e), 17 and 28(3)(g); CCPA deletion requests).
 * Everything here is permanent.
 */

/** Tables holding data copied from Shopify and Meta or derived from it, children first. */
const STORE_TABLES = [t.pixelEvents, t.orderLines, t.refunds, t.orders, t.customers, t.cogsLedger, t.variants, t.products, t.adInsights, t.manualAdSpend, t.adCampaignSpend, t.importBatches, t.syncRuns, t.notificationLog, t.orderCostOverrides] as const;
/** Credentials, destinations and configuration. */
const ACCOUNT_TABLES = [t.connections, t.notificationChannels, t.alertRules, t.pixelSettings, t.costRules, t.expenses, t.adIngest, t.storePrefs] as const;

/**
 * Deletes every synced record of one store and, with `everything`, also its
 * connections, digest channels, API tokens scoped to it and its settings: the
 * store is back to a fresh state. Other stores are not touched.
 */
export async function deleteStoreData(db: Db, storeId: number, opts: { everything: boolean }): Promise<void> {
  await db.transaction(async (tx) => {
    for (const table of STORE_TABLES) await tx.delete(table).where(eq(table.storeId, storeId));
    if (opts.everything) {
      for (const table of ACCOUNT_TABLES) await tx.delete(table).where(eq(table.storeId, storeId));
      await tx.delete(t.apiTokens).where(eq(t.apiTokens.storeId, storeId));
      await tx.delete(t.settings).where(eq(t.settings.id, storeId));
    } else {
      // Without their data the cursors are meaningless: the next sync starts over.
      await tx.update(t.connections).set({ cursor: null, lastSyncedAt: null }).where(eq(t.connections.storeId, storeId));
    }
  });
}

/**
 * Erases one customer (a data-subject erasure request passed on by the merchant):
 * removes the customer record and unlinks their orders, which keep only amounts,
 * products and dates. Returns null for input that is not a Shopify customer ID.
 */
export async function eraseCustomer(db: Db, storeId: number, shopifyCustomerId: string): Promise<{ orders: number; found: boolean } | null> {
  const gid = shopifyCustomerGid(shopifyCustomerId);
  if (!gid) return null;
  const id = pseudonymiseCustomerId(gid, await getPseudonymKey(db, storeId));
  return db.transaction(async (tx) => {
    // Pixel events of the browsers that placed this customer's orders: the whole journey goes.
    const orderIds = (await tx.select({ id: t.orders.id }).from(t.orders).where(and(eq(t.orders.storeId, storeId), eq(t.orders.customerId, id)))).map((o) => o.id);
    if (orderIds.length) {
      const conv = await tx
        .select({ visitor: t.pixelEvents.visitor, client: t.pixelEvents.client })
        .from(t.pixelEvents)
        .where(and(eq(t.pixelEvents.storeId, storeId), inArray(t.pixelEvents.orderId, orderIds)));
      const visitors = [...new Set(conv.map((c) => c.visitor))];
      // The browser's Shopify client ids, also from its other events, reach its other storage.
      const linked = visitors.length
        ? await tx
            .selectDistinct({ client: t.pixelEvents.client })
            .from(t.pixelEvents)
            .where(and(eq(t.pixelEvents.storeId, storeId), inArray(t.pixelEvents.visitor, visitors), isNotNull(t.pixelEvents.client)))
        : [];
      const clients = [...new Set([...conv.map((c) => c.client), ...linked.map((c) => c.client)].filter((c): c is string => Boolean(c)))];
      if (visitors.length) {
        await tx
          .delete(t.pixelEvents)
          .where(
            and(
              eq(t.pixelEvents.storeId, storeId),
              clients.length ? or(inArray(t.pixelEvents.visitor, visitors), and(isNotNull(t.pixelEvents.client), inArray(t.pixelEvents.client, clients))) : inArray(t.pixelEvents.visitor, visitors),
            ),
          );
      }
    }
    const unlinked = await tx
      .update(t.orders)
      .set({ customerId: null })
      .where(and(eq(t.orders.storeId, storeId), eq(t.orders.customerId, id)))
      .returning({ id: t.orders.id });
    const removed = await tx
      .delete(t.customers)
      .where(and(eq(t.customers.storeId, storeId), eq(t.customers.id, id)))
      .returning({ id: t.customers.id });
    return { orders: unlinked.length, found: removed.length > 0 || unlinked.length > 0 };
  });
}

/**
 * Retention, for every store: deletes orders (with their lines and refunds), ad rows,
 * pixel events and logs older than `days`, then customers left without any order in their store.
 */
export async function pruneOldData(db: Db, days: number, now = new Date()): Promise<{ orders: number; adRows: number }> {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const cutoffDay = cutoff.toISOString().slice(0, 10);
  return db.transaction(async (tx) => {
    const old = tx.select({ storeId: t.orders.storeId, id: t.orders.id }).from(t.orders).where(lt(t.orders.createdAt, cutoff));
    await tx.delete(t.orderLines).where(sql`(${t.orderLines.storeId}, ${t.orderLines.orderId}) in ${old}`);
    await tx.delete(t.refunds).where(sql`(${t.refunds.storeId}, ${t.refunds.orderId}) in ${old}`);
    const gone = await tx.delete(t.orders).where(lt(t.orders.createdAt, cutoff)).returning({ id: t.orders.id });
    await tx
      .delete(t.customers)
      .where(notExists(tx.select({ one: sql`1` }).from(t.orders).where(and(eq(t.orders.storeId, t.customers.storeId), eq(t.orders.customerId, t.customers.id)))));
    const ads = await tx.delete(t.adInsights).where(lt(t.adInsights.date, cutoffDay)).returning({ id: t.adInsights.adId });
    await tx.delete(t.manualAdSpend).where(lt(t.manualAdSpend.date, cutoffDay));
    await tx.delete(t.adCampaignSpend).where(lt(t.adCampaignSpend.date, cutoffDay));
    await tx.delete(t.syncRuns).where(lt(t.syncRuns.startedAt, cutoff));
    await tx.delete(t.notificationLog).where(lt(t.notificationLog.createdAt, cutoff));
    await tx.delete(t.auditLog).where(lt(t.auditLog.at, cutoff));
    await tx.delete(t.pixelEvents).where(lt(t.pixelEvents.at, cutoff));
    return { orders: gone.length, adRows: ads.length };
  });
}

/**
 * Deletes pixel events older than `days` (PIXEL_RETENTION_DAYS, default 400). Runs after every
 * scheduled sync whether or not DATA_RETENTION_DAYS is set: the pixel endpoint is open to the
 * internet, so its table must not grow without end.
 */
export async function prunePixelEvents(db: Db, days: number, now = new Date()): Promise<{ pixelEvents: number }> {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const gone = await db.delete(t.pixelEvents).where(lt(t.pixelEvents.at, cutoff)).returning({ id: t.pixelEvents.id });
  return { pixelEvents: gone.length };
}
