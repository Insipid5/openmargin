import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { customers, orders, settings } from "@/db/schema";
import { chunk } from "@/db/upsert";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import type { ParsedOrder } from "@/lib/shopify/parse";

/*
 * Data minimisation. The reports only need to know that two orders belong to the
 * same customer, never who that customer is. So the Shopify customer ID is replaced
 * by a keyed hash (HMAC-SHA-256) before anything is stored. The hashing secret is
 * random, made once per install and stored encrypted with APP_SECRET: a copy of the
 * database alone cannot be linked back to Shopify customers, and rotating APP_SECRET
 * keeps the pseudonyms stable. No name, email, phone or address is ever requested.
 */

export const PSEUDONYM_PREFIX = "c_";
const SHOPIFY_CUSTOMER = "gid://shopify/Customer/";

/** "gid://shopify/Customer/123" or "123" → the full Shopify customer GID; null for anything else. */
export function shopifyCustomerGid(input: string): string | null {
  const id = input.trim();
  if (/^\d{1,20}$/.test(id)) return `${SHOPIFY_CUSTOMER}${id}`;
  return /^gid:\/\/shopify\/Customer\/\d{1,20}$/.test(id) ? id : null;
}

/** The stored pseudonym of a customer ID. Values that are already pseudonyms are returned unchanged. */
export function pseudonymiseCustomerId(id: string, hashSecret: string): string {
  if (id.startsWith(PSEUDONYM_PREFIX)) return id;
  return `${PSEUDONYM_PREFIX}${createHmac("sha256", hashSecret).update(id).digest("hex").slice(0, 32)}`;
}

/** Copies of the parsed orders with every customer ID replaced by its pseudonym. */
export function pseudonymiseOrders(page: readonly ParsedOrder[], hashSecret: string): ParsedOrder[] {
  return page.map((p) => ({
    ...p,
    order: { ...p.order, customerId: p.order.customerId ? pseudonymiseCustomerId(p.order.customerId, hashSecret) : null },
    customer: p.customer ? { ...p.customer, id: pseudonymiseCustomerId(p.customer.id, hashSecret) } : null,
  }));
}

async function storedSecret(db: Db, storeId: number): Promise<string | null> {
  const [row] = await db.select({ value: settings.pseudonymKey }).from(settings).where(eq(settings.id, storeId));
  return row?.value ? decryptSecret(row.value) : null;
}

/** A store's pseudonymisation secret, created on first use. Each store has its own. */
export async function getPseudonymKey(db: Db, storeId: number): Promise<string> {
  const existing = await storedSecret(db, storeId);
  if (existing) return existing;
  const encrypted = encryptSecret(randomBytes(32).toString("base64url"));
  // coalesce: if two requests race, the first stored value wins and both read it back.
  await db
    .insert(settings)
    .values({ id: storeId, pseudonymKey: encrypted })
    .onConflictDoUpdate({ target: settings.id, set: { pseudonymKey: sql`coalesce(${settings.pseudonymKey}, ${encrypted})` } });
  return (await storedSecret(db, storeId))!;
}

/**
 * One-off upgrade for installs that synced before pseudonyms existed: rewrites
 * stored Shopify customer IDs to their pseudonyms. Safe to run on every start;
 * it does nothing once no raw ID is left.
 */
export async function pseudonymiseStoredCustomers(db: Db, storeId: number): Promise<number> {
  const raw = await db.select().from(customers).where(and(eq(customers.storeId, storeId), like(customers.id, `${SHOPIFY_CUSTOMER}%`)));
  const linked = await db.selectDistinct({ id: orders.customerId }).from(orders).where(and(eq(orders.storeId, storeId), like(orders.customerId, `${SHOPIFY_CUSTOMER}%`)));
  const ids = [...new Set([...raw.map((r) => r.id), ...linked.map((o) => o.id!)])];
  if (!ids.length) return 0;
  const hashSecret = await getPseudonymKey(db, storeId);
  const firstOrder = new Map(raw.map((r) => [r.id, r.firstOrderAt]));
  await db.transaction(async (tx) => {
    for (const part of chunk(ids, 200)) {
      const rows = part.filter((id) => firstOrder.has(id)).map((id) => ({ storeId, id: pseudonymiseCustomerId(id, hashSecret), firstOrderAt: firstOrder.get(id) ?? null }));
      if (rows.length) {
        await tx
          .insert(customers)
          .values(rows)
          .onConflictDoUpdate({ target: [customers.storeId, customers.id], set: { firstOrderAt: sql`least(${customers.firstOrderAt}, excluded.first_order_at)` } });
      }
      for (const id of part) {
        await tx
          .update(orders)
          .set({ customerId: pseudonymiseCustomerId(id, hashSecret) })
          .where(and(eq(orders.storeId, storeId), eq(orders.customerId, id)));
      }
      await tx.delete(customers).where(and(eq(customers.storeId, storeId), inArray(customers.id, part)));
    }
  });
  return ids.length;
}
