import "server-only";
import { and, count, desc, eq, isNotNull, min, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { connections, notificationChannels, orderLines, orders, pixelSettings, syncRuns } from "@/db/schema";
import { isDemo } from "@/lib/auth";
import { listCostKeys, loadFacts, settingsFor, storeToday, variantsWithoutCost } from "@/lib/data";
import { addDays, reconcileDays, toDayKey } from "@/lib/metrics";
import { MetaClient } from "@/lib/meta/client";
import { prefsFor } from "@/lib/prefs";
import { decryptSecret } from "@/lib/secrets";
import { HISTORY_WARNING, historyLimited, missingScopes } from "@/lib/shopify/parse";
import { ShopifyClient } from "@/lib/shopify/client";
import { currentStore, currentStoreId } from "@/lib/stores";
import { parseShopifyCredentials } from "@/lib/sync";
import { evaluateSetup, scopesFromWarning, type SetupInput } from "./checks";

export interface LiveResults {
  shopify?: { ok: boolean; error?: string; missingScopes?: string[]; historyLimited?: boolean };
  meta?: { ok: boolean; error?: string };
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Asks Shopify and Meta now, with the saved credentials, whether they still work and which scopes
 * Shopify grants. Read-only calls; nothing is saved except a corrected scope warning on Shopify.
 */
export async function runLiveChecks(): Promise<LiveResults> {
  if (isDemo()) return {};
  const storeId = await currentStoreId();
  const db = await getDb();
  const conns = await db.select().from(connections).where(eq(connections.storeId, storeId));
  const out: LiveResults = {};
  const shop = conns.find((c) => c.provider === "shopify");
  if (shop) {
    try {
      const info = await new ShopifyClient({
        shop: shop.account,
        credentials: parseShopifyCredentials(decryptSecret(shop.encryptedToken)),
        maxRetries: 1,
      }).shop();
      const missing = info.scopes ? missingScopes(info.scopes) : [];
      const limited = info.scopes ? historyLimited(info.scopes) : false;
      out.shopify = { ok: true, missingScopes: missing, historyLimited: limited };
      const warning =
        [
          missing.length
            ? `The app is missing these Admin API scopes: ${missing.join(", ")}. Add them to the app version in the Dev Dashboard, release it, approve the update on the store, then reconnect.`
            : null,
          limited ? HISTORY_WARNING : null,
        ]
          .filter(Boolean)
          .join(" ") || null;
      if (warning !== shop.warning)
        await db
          .update(connections)
          .set({ warning })
          .where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
    } catch (err) {
      out.shopify = { ok: false, error: message(err) };
    }
  }
  const meta = conns.find((c) => c.provider === "meta");
  if (meta) {
    try {
      await new MetaClient({ adAccountId: meta.account, accessToken: decryptSecret(meta.encryptedToken), maxRetries: 1 }).accountInfo();
      out.meta = { ok: true };
    } catch (err) {
      out.meta = { ok: false, error: message(err) };
    }
  }
  return out;
}

/** Everything the setup checks look at, for the current store. */
export async function loadSetupInput(live: LiveResults = {}, now = new Date()): Promise<SetupInput> {
  const storeId = await currentStoreId();
  const db = await getDb();
  const demo = isDemo();
  const [store, s, prefs, today] = await Promise.all([currentStore(), settingsFor(storeId), prefsFor(storeId), storeToday()]);
  const [conns, runs, [orderStats], [pixel], channels] = await Promise.all([
    db.select().from(connections).where(eq(connections.storeId, storeId)),
    db.select().from(syncRuns).where(eq(syncRuns.storeId, storeId)).orderBy(desc(syncRuns.startedAt)).limit(30),
    db
      .select({ n: count(), first: min(orders.createdAt) })
      .from(orders)
      .where(eq(orders.storeId, storeId)),
    db.select().from(pixelSettings).where(eq(pixelSettings.storeId, storeId)),
    db
      .select({ enabled: notificationChannels.enabled, lastError: notificationChannels.lastError })
      .from(notificationChannels)
      .where(and(eq(notificationChannels.storeId, storeId), isNotNull(notificationChannels.id))),
  ]);
  const shop = conns.find((c) => c.provider === "shopify");
  const meta = conns.find((c) => c.provider === "meta");
  const lastRun = (p: string) => {
    const r = runs.find((x) => x.provider === p);
    return r ? { status: r.status, message: r.message, at: r.finishedAt ?? r.startedAt, records: r.records } : null;
  };
  // The demo has no stored connections; its generated data stands in for them.
  const shopifyConnected = Boolean(shop) || (demo && Number(orderStats?.n ?? 0) > 0);
  const metaConnected = Boolean(meta) || (demo && runs.some((r) => r.provider === "meta"));

  // Costs: variants sold without a cost, and yesterday against Shopify's own totals.
  const [missing, keys] = await Promise.all([variantsWithoutCost(30), listCostKeys()]);
  const facts = await loadFacts({ from: addDays(today, -30), to: addDays(today, -1) });
  const sold = missing.filter((m) => m.units > 0);
  // postgres-js refuses a Date inside a raw sql`` template, so the bound is an ISO string.
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const [soldRow] = await db
    .select({ n: sql<number>`count(distinct ${orderLines.variantId})::int` })
    .from(orderLines)
    .innerJoin(orders, and(eq(orders.storeId, orderLines.storeId), eq(orders.id, orderLines.orderId)))
    .where(and(eq(orderLines.storeId, storeId), isNotNull(orderLines.variantId), sql`${orders.createdAt} >= ${since}::timestamptz`));
  const soldCount = Number(soldRow?.n ?? 0);
  const days = [...new Set(facts.orders.map((o) => o.day))].sort();
  const lastDay = days.includes(addDays(today, -1)) ? addDays(today, -1) : days.at(-1);
  let reconcile: SetupInput["costs"]["reconcile"] = null;
  if (lastDay) {
    const dayOrders = facts.orders.filter((o) => o.day === lastDay);
    const dayRefunds = facts.refunds.filter((r) => r.day === lastDay);
    const ours =
      dayOrders.reduce((n, o) => n + o.grossSales - o.discounts + o.shippingCharged + (o.taxesIncluded ? 0 : o.taxes), 0) -
      dayRefunds.reduce((n, r) => n + r.amount + (r.tax ?? 0), 0);
    const diff = reconcileDays(dayOrders, dayRefunds)[0];
    reconcile = {
      day: lastDay,
      ours: Math.round(ours * 100) / 100,
      shopify: diff ? diff.shopify : Math.round(ours * 100) / 100,
      difference: diff ? diff.difference : 0,
      orders: dayOrders.length,
    };
  }

  const shopRun = lastRun("shopify");
  return {
    now,
    skipped: prefs.setup?.skipped ?? [],
    store: { name: store.name, currency: s.currency, timezone: s.timezone, confirmed: Boolean(prefs.setup?.startedAt) || demo },
    shopify: {
      connected: shopifyConnected,
      shop: shop?.account ?? (demo ? "demo store" : null),
      currency: shop?.currency ?? null,
      timezone: shop?.timezone ?? null,
      missingScopes: live.shopify?.missingScopes ?? scopesFromWarning(shop?.warning),
      historyLimited: live.shopify?.historyLimited ?? Boolean(shop?.warning?.includes("read_all_orders")),
      lastRun: shopRun,
      orders: Number(orderStats?.n ?? 0),
      firstOrderDay: orderStats?.first ? toDayKey(new Date(orderStats.first), s.timezone) : null,
      live: live.shopify ? { ok: live.shopify.ok, error: live.shopify.error } : null,
    },
    costs: {
      variantsSold: soldCount,
      uncostedSold: sold.length,
      examples: sold.map((x) => x.name),
      defaultCogsPercent: s.defaultCogsPercent,
      reconcile,
      currency: s.currency,
      // Shopify Payments is what the default fee describes; other gateways need their own.
      gatewaysWithoutFee: keys.gateways.filter((g) => !s.gatewayFees[g] && g !== "shopify_payments"),
      methodsWithoutRate: keys.shippingMethods.filter((m) => s.shippingRates[m] === undefined),
    },
    meta: {
      connected: metaConnected,
      account: meta?.account ?? (demo ? "demo ad account" : null),
      lastRun: lastRun("meta"),
      warning: meta?.warning ?? null,
      live: live.meta ?? null,
    },
    pixel: { installed: Boolean(pixel), lastEventAt: pixel?.lastEventAt ?? null, origins: pixel?.allowedOrigins.length ?? 0 },
    digest: {
      enabled: s.digestEnabled,
      channels: channels.filter((c) => c.enabled).length,
      lastError: channels.find((c) => c.lastError)?.lastError ?? null,
      goal: prefs.monthlyProfitGoal,
    },
  };
}

export async function loadSetup(live: LiveResults = {}) {
  const input = await loadSetupInput(live);
  return { input, ...evaluateSetup(input) };
}
