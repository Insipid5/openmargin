"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { connections, instance, settings, stores } from "@/db/schema";
import { requireOwner, requireViewer } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { cookieSecure } from "@/lib/cookie";
import { readInstance, refreshEcbRates, storeCurrencies } from "@/lib/fx";
import { refreshConversionNotes } from "@/lib/fx-daily";
import { deleteStoreData } from "@/lib/privacy";
import { listAllStores, STORE_COOKIE, visibleStores } from "@/lib/stores";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

async function setStoreCookie(id: number) {
  const proto = (await headers()).get("x-forwarded-proto");
  (await cookies()).set(STORE_COOKIE, String(id), { httpOnly: true, sameSite: "lax", secure: cookieSecure(proto), path: "/", maxAge: 365 * 86_400 });
}

/** Where to land after switching: the same page, except pages about one record of the old store. */
function landing(referer: string | null, view?: "all"): string {
  if (view === "all") return "/?view=all";
  try {
    const url = new URL(referer ?? "/", "http://x");
    const path = url.pathname.startsWith("/orders/") ? "/orders" : url.pathname;
    const keep = new URLSearchParams();
    for (const k of ["range", "from", "to"]) if (url.searchParams.get(k)) keep.set(k, url.searchParams.get(k)!);
    const safe = /^\/[a-z0-9/-]*$/i.test(path) && !path.startsWith("//") ? path : "/";
    return keep.size ? `${safe}?${keep}` : safe;
  } catch {
    return "/";
  }
}

/** The store switcher. Any viewer; only stores they may see. */
export async function switchStoreAction(storeId: number) {
  await requireViewer();
  if (!(await visibleStores()).some((s) => s.id === storeId)) throw new Error("You do not have access to that store.");
  await setStoreCookie(storeId);
  redirect(landing((await headers()).get("referer")));
}

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a three-letter currency code, e.g. EUR");

const timezoneSchema = z
  .string()
  .trim()
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown timezone");

const storeSchema = z.object({
  name: z.string().trim().min(1, "Give the store a name").max(80),
  currency: currencySchema,
  timezone: timezoneSchema,
});

/** Adds a store and switches to it. Its connections, costs and settings start empty. */
export async function createStoreAction(_: ActionState, form: FormData): Promise<ActionState> {
  let id: number;
  try {
    await requireOwner();
    const input = storeSchema.parse({ name: form.get("name"), currency: form.get("currency") || "USD", timezone: form.get("timezone") || "UTC" });
    const db = await getDb();
    const [store] = await db.insert(stores).values({ name: input.name }).returning();
    id = store!.id;
    await db.insert(settings).values({ id, currency: input.currency, timezone: input.timezone }).onConflictDoNothing();
    await audit("store.created", { storeId: id, detail: `${input.name} (${input.currency})` });
  } catch (err) {
    return { error: errorMessage(err) };
  }
  await setStoreCookie(id);
  redirect("/connections");
}

export async function renameStoreAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireOwner();
    const id = z.coerce.number().int().parse(form.get("id"));
    const name = z.string().trim().min(1, "Give the store a name").max(80).parse(form.get("name"));
    const db = await getDb();
    const done = await db.update(stores).set({ name }).where(eq(stores.id, id)).returning({ id: stores.id });
    if (!done.length) return { error: "That store no longer exists." };
    await audit("store.renamed", { storeId: id, detail: name });
    revalidatePath("/", "layout");
    return { ok: true, message: "Renamed." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Changes one store's reporting currency (e.g. after the shop switched currency in Shopify). */
export async function setStoreCurrencyAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireOwner();
    const id = z.coerce.number().int().parse(form.get("id"));
    const currency = currencySchema.parse(form.get("currency"));
    const db = await getDb();
    const [before] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, id));
    if (!before) return { error: "That store no longer exists." };
    if (before.currency === currency) return { ok: true, message: `The store already reports in ${currency}.` };
    await db.update(settings).set({ currency, updatedAt: new Date() }).where(eq(settings.id, id));
    // Meta spend is stored converted into the store's currency: read it again in the new one.
    await db.update(connections).set({ cursor: null, lastSyncedAt: null }).where(and(eq(connections.storeId, id), eq(connections.provider, "meta")));
    await refreshConversionNotes(db);
    await audit("settings.currency", { storeId: id, detail: `${before.currency} → ${currency}` });
    revalidatePath("/", "layout");
    return { ok: true, message: `The store now reports in ${currency} (was ${before.currency}).` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Deletes a store with all its data, connections, channels and tokens. The last store cannot be deleted. */
export async function deleteStoreAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireOwner();
    const id = z.coerce.number().int().parse(form.get("id"));
    if (String(form.get("confirm") ?? "").trim() !== "DELETE") return { error: "Type DELETE to confirm." };
    const all = await listAllStores();
    const store = all.find((s) => s.id === id);
    if (!store) return { error: "That store no longer exists." };
    if (all.length === 1) return { error: "This is the only store. Use Costs & settings › Data & privacy to delete its data instead." };
    const db = await getDb();
    await deleteStoreData(db, id, { everything: true });
    await db.delete(stores).where(eq(stores.id, id));
    await audit("store.deleted", { storeId: id, detail: store.name });
    revalidatePath("/", "layout");
    return { ok: true, message: `${store.name} and all its data are deleted.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Reporting currency, typed-in rates and the automatic ECB rates switch. */
export async function saveFxAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireOwner();
    const db = await getDb();
    const reportingCurrency = currencySchema.parse(form.get("reportingCurrency"));
    const fxAuto = form.get("fxAuto") === "on";
    const currencies = await storeCurrencies(db);
    const rates: Record<string, number> = {};
    for (const c of currencies) {
      if (c === reportingCurrency) continue;
      const raw = String(form.get(`rate[${c}]`) ?? "").trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0 || n > 1e6) return { error: `The rate for ${c} must be a positive number.` };
      rates[c] = n;
    }
    const before = await readInstance(db);
    const changedRates = JSON.stringify(rates) !== JSON.stringify(before.fxBase === reportingCurrency ? before.fxRates : {});
    await db
      .insert(instance)
      .values({ id: 1, reportingCurrency, fxAuto, fxRates: rates, fxBase: reportingCurrency })
      .onConflictDoUpdate({
        target: instance.id,
        set: {
          reportingCurrency,
          fxAuto,
          fxRates: rates,
          fxBase: reportingCurrency,
          ...(changedRates || before.reportingCurrency !== reportingCurrency ? { fxSource: "manual", fxDate: new Date().toISOString().slice(0, 10) } : {}),
          updatedAt: new Date(),
        },
      });
    await refreshConversionNotes(db);
    await audit("settings.currency", { detail: `reporting ${reportingCurrency}; ${Object.entries(rates).map(([c, r]) => `1 ${c} = ${r} ${reportingCurrency}`).join(", ") || "no rates"}; ECB ${fxAuto ? "on" : "off"}` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved. The All stores view uses these rates." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function fetchEcbNowAction(): Promise<ActionState> {
  try {
    await requireOwner();
    const db = await getDb();
    const r = await refreshEcbRates(db);
    await refreshConversionNotes(db);
    await audit("settings.currency.ecb", { detail: `ECB rates of ${r.date}` });
    revalidatePath("/", "layout");
    const missing = r.missing.length ? ` The ECB does not quote ${r.missing.join(", ")}; type those in.` : "";
    return { ok: true, message: `Fetched the ECB reference rates of ${r.date}.${missing}` };
  } catch (err) {
    return { error: `Could not fetch the ECB rates: ${errorMessage(err)}` };
  }
}
