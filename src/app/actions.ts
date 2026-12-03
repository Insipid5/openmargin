"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { connections, instance, settings } from "@/db/schema";
import { appSecret } from "@/lib/env";
import { encrypt } from "@/lib/crypto";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { currentStoreId } from "@/lib/stores";
import { applyShopCurrency, parseShopifyCredentials, runSync } from "@/lib/sync";
import { ShopifyClient, type ShopifyCredentials } from "@/lib/shopify/client";
import { fillFromSaved } from "@/lib/shopify/reconnect";
import { decryptSecret } from "@/lib/secrets";
import { conversionNote } from "@/lib/fx-daily";
import { HISTORY_WARNING, historyLimited, isShopDomain, missingScopes, normalizeShopDomain } from "@/lib/shopify/parse";
import { parseCostOverrides } from "@/lib/cost-overrides";
import { MetaClient, normalizeAdAccountId } from "@/lib/meta/client";
import { isThemeId, THEMES } from "@/themes/registry";

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/**
 * Runs a sync after the response has been sent. Pages are force-dynamic, so the
 * next request shows fresh numbers; nothing needs revalidating here. Errors are
 * recorded in the sync log by runSync; anything else is logged, never thrown.
 */
function startBackgroundSync(db: Awaited<ReturnType<typeof getDb>>, storeId: number) {
  runSync(db, storeId, "manual").catch((err) => console.error("[sync] background sync failed:", err));
}

/** Starts a sync of the current store in the background; progress shows up in the sync log. */
export async function syncNowAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    startBackgroundSync(db, storeId);
    return { ok: true, message: "Sync started" };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

const shopDomain = z
  .string()
  .trim()
  .min(3, "Enter your shop domain, e.g. my-store.myshopify.com")
  .transform(normalizeShopDomain)
  .refine(isShopDomain, "Use the store's .myshopify.com domain (Settings › Domains in Shopify), e.g. my-store.myshopify.com");

const shopifySchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("client"),
    shop: shopDomain,
    clientId: z.string().trim().min(8, "Paste the app's client ID from the Dev Dashboard"),
    clientSecret: z.string().trim().min(8, "Paste the app's client secret from the Dev Dashboard"),
  }),
  z.object({
    method: z.literal("token"),
    shop: shopDomain,
    token: z.string().trim().min(10, "Paste the Admin API access token (starts with shpat_)"),
  }),
]);

async function savedShopify(storeId: number) {
  const db = await getDb();
  const [row] = await db.select().from(connections).where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")));
  if (!row) return null;
  return { row, shop: row.account, credentials: parseShopifyCredentials(decryptSecret(row.encryptedToken)) };
}

export async function connectShopifyAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const saved = await savedShopify(storeId);
    const input = shopifySchema.parse(fillFromSaved(Object.fromEntries(form), saved));
    const shop = input.shop;
    const credentials: ShopifyCredentials =
      input.method === "client" ? { clientId: input.clientId, clientSecret: input.clientSecret } : { accessToken: input.token };
    const client = new ShopifyClient({ shop, credentials, maxRetries: 1 });
    const info = await client.shop();
    const db = await getDb();
    // Same shop: keep the sync position, so reconnecting does not start the history over.
    const keep = saved?.shop === shop ? { cursor: saved.row.cursor, lastSyncedAt: saved.row.lastSyncedAt } : { cursor: null, lastSyncedAt: null };
    const missing = info.scopes ? missingScopes(info.scopes) : [];
    const warnings = [
      missing.length
        ? `The app is missing these Admin API scopes: ${missing.join(", ")}. Add them to the app version in the Dev Dashboard, release it, approve the update on the store, then reconnect.`
        : null,
      info.scopes && historyLimited(info.scopes) ? HISTORY_WARNING : null,
    ].filter(Boolean);
    const warning = warnings.length ? warnings.join(" ") : null;
    const row = {
      storeId,
      provider: "shopify" as const,
      account: shop,
      encryptedToken: encrypt(JSON.stringify(credentials), appSecret()),
      ...keep,
      currency: info.currencyCode,
      timezone: info.ianaTimezone,
      warning,
    };
    await db.insert(connections).values(row).onConflictDoUpdate({ target: [connections.storeId, connections.provider], set: row });
    await applyShopCurrency(db, storeId, info.currencyCode, info.ianaTimezone);
    await audit("connection.shopify", { storeId, detail: shop });
    startBackgroundSync(db, storeId);
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: warning ? `Connected ${info.name}, with a warning: ${warning}` : `Connected ${info.name}. The first sync has started.`,
    };
  } catch (err) {
    if (err instanceof z.ZodError) return { error: err.issues[0]?.message };
    return { error: errorMessage(err) };
  }
}

const metaSchema = z.object({
  account: z.string().trim().regex(/^(act_)?\d+$/, "Ad account ID is a number, e.g. act_1234567890"),
  token: z.string().trim().min(20, "Paste a Meta access token with the ads_read permission"),
});

export async function connectMetaAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db0 = await getDb();
    const [savedMeta] = await db0.select().from(connections).where(and(eq(connections.storeId, storeId), eq(connections.provider, "meta")));
    const typedAccount = String(form.get("account") ?? "").trim() || savedMeta?.account || "";
    const typedToken = String(form.get("token") ?? "").trim();
    // A blank token keeps the saved one, for the same ad account only.
    const sameAccount = Boolean(savedMeta) && /^(act_)?\d+$/.test(typedAccount) && normalizeAdAccountId(typedAccount) === savedMeta!.account;
    const token = typedToken || (sameAccount ? decryptSecret(savedMeta!.encryptedToken) : "");
    const input = metaSchema.parse({ account: typedAccount, token });
    const account = normalizeAdAccountId(input.account);
    const info = await new MetaClient({ adAccountId: account, accessToken: input.token, maxRetries: 1 }).accountInfo();
    const db = await getDb();
    const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
    const storeCurrency = s?.currency;
    const note = storeCurrency && info.currency ? (await conversionNote(db, info.currency, storeCurrency)).note : null;
    const row = {
      storeId,
      provider: "meta" as const,
      account,
      encryptedToken: encrypt(input.token, appSecret()),
      // Same account and currency: keep the sync position; otherwise read (and convert) everything again.
      cursor: sameAccount && savedMeta!.currency === (info.currency ?? null) ? savedMeta!.cursor : null,
      lastSyncedAt: sameAccount && savedMeta!.currency === (info.currency ?? null) ? savedMeta!.lastSyncedAt : null,
      currency: info.currency ?? null,
      timezone: info.timezone_name ?? null,
      warning: note,
    };
    await db.insert(connections).values(row).onConflictDoUpdate({ target: [connections.storeId, connections.provider], set: row });
    await audit("connection.meta", { storeId, detail: account });
    startBackgroundSync(db, storeId);
    revalidatePath("/", "layout");
    return { ok: true, message: `Connected ${info.name}. The first sync has started.${note ? ` ${note}` : ""}` };
  } catch (err) {
    if (err instanceof z.ZodError) return { error: err.issues[0]?.message };
    return { error: errorMessage(err) };
  }
}

export async function disconnectAction(provider: "shopify" | "meta"): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.delete(connections).where(and(eq(connections.storeId, storeId), eq(connections.provider, provider === "meta" ? "meta" : "shopify")));
    await audit("connection.disconnect", { storeId, detail: provider });
    revalidatePath("/", "layout");
    return { ok: true, message: "Disconnected. Synced data is kept." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

const num = (min: number, max: number) => z.coerce.number().min(min).max(max);

const settingsSchema = z.object({
  currency: z.string().trim().length(3).toUpperCase(),
  timezone: z.string().trim().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown timezone"),
  paymentFeePercent: num(0, 100),
  paymentFeeFixed: num(0, 1000),
  fulfilmentCostPerOrder: num(0, 10000),
  shippingCostFromCharged: z.boolean(),
  monthlyFixedCosts: num(0, 1e9),
  defaultCogsPercent: num(0, 100),
  gatewayFees: z.record(z.string(), z.object({ percent: num(0, 100), fixed: num(0, 1000) })),
  shippingRates: z.record(z.string(), num(0, 10000)),
});

export async function saveSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const { gatewayFees, shippingRates } = parseCostOverrides(form.entries());
    const input = settingsSchema.parse({
      currency: form.get("currency"),
      timezone: form.get("timezone"),
      paymentFeePercent: form.get("paymentFeePercent"),
      paymentFeeFixed: form.get("paymentFeeFixed"),
      fulfilmentCostPerOrder: form.get("fulfilmentCostPerOrder"),
      shippingCostFromCharged: form.get("shippingCostFromCharged") === "on",
      monthlyFixedCosts: form.get("monthlyFixedCosts"),
      defaultCogsPercent: form.get("defaultCogsPercent"),
      gatewayFees,
      shippingRates,
    });
    const storeId = await currentStoreId();
    const db = await getDb();
    await db
      .insert(settings)
      .values({ id: storeId, ...input, updatedAt: new Date() })
      .onConflictDoUpdate({ target: settings.id, set: { ...input, updatedAt: new Date() } });
    await audit("settings.costs", { storeId, detail: `currency ${input.currency}, timezone ${input.timezone}` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Settings saved. Every report now uses these costs." };
  } catch (err) {
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      return { error: `${issue?.path.join(".") || "Value"}: ${issue?.message}` };
    }
    return { error: errorMessage(err) };
  }
}

/** Sets the theme every browser gets until it picks its own (the admin's choice beats DEFAULT_THEME). */
export async function setInstanceThemeAction(theme: string): Promise<ActionState> {
  try {
    await requireAdmin();
    if (!isThemeId(theme)) return { error: "Unknown theme." };
    const db = await getDb();
    await db
      .insert(instance)
      .values({ id: 1, theme, updatedAt: new Date() })
      .onConflictDoUpdate({ target: instance.id, set: { theme, updatedAt: new Date() } });
    await audit("settings.theme", { detail: theme });
    revalidatePath("/", "layout");
    return { ok: true, message: `${THEMES[theme].name} is now the default for this install.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
