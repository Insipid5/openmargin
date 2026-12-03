"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { pixelSettings } from "@/db/schema";
import { MAX_LOOKBACK, pixelSettingsFor } from "@/lib/attribution/data";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { MAX_ORIGINS, normalizeOrigin, parseOriginList } from "@/lib/pixel/event";
import { clearRefusedOrigins, generateIngestKey } from "@/lib/pixel/ingest";
import { currentStoreId } from "@/lib/stores";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

const settingsSchema = z.object({
  lookbackDays: z.coerce.number().int().min(1, "Lookback is 1–90 days").max(MAX_LOOKBACK, "Lookback is 1–90 days"),
});

export async function savePixelSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const { lookbackDays } = settingsSchema.parse({ lookbackDays: form.get("lookbackDays") });
    const allowedOrigins = parseOriginList(String(form.get("allowedOrigins") ?? ""));
    const storeId = await currentStoreId();
    const db = await getDb();
    await pixelSettingsFor(db, storeId);
    await db.update(pixelSettings).set({ allowedOrigins, lookbackDays }).where(eq(pixelSettings.storeId, storeId));
    clearRefusedOrigins(storeId);
    await audit("pixel.settings", { storeId, detail: `${allowedOrigins.length} allowed address(es), lookback ${lookbackDays} days` });
    revalidatePath("/attribution/pixel");
    revalidatePath("/attribution");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Adds one refused origin to the allowed list (the "Allow" button next to it). */
export async function allowPixelOriginAction(origin: string): Promise<ActionState> {
  try {
    await requireAdmin();
    const o = normalizeOrigin(origin);
    if (!o) throw new Error("Not a shop address.");
    const storeId = await currentStoreId();
    const db = await getDb();
    const cfg = await pixelSettingsFor(db, storeId);
    if (!cfg.allowedOrigins.includes(o)) {
      if (cfg.allowedOrigins.length >= MAX_ORIGINS) throw new Error(`At most ${MAX_ORIGINS} addresses.`);
      await db.update(pixelSettings).set({ allowedOrigins: [...cfg.allowedOrigins, o] }).where(eq(pixelSettings.storeId, storeId));
    }
    clearRefusedOrigins(storeId);
    await audit("pixel.origin_allowed", { storeId, detail: o });
    revalidatePath("/attribution/pixel");
    return { ok: true, message: `${o} allowed.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** A new ingest key: the old snippet stops working at once and must be replaced in Shopify. */
export async function rotatePixelKeyAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await pixelSettingsFor(db, storeId);
    await db.update(pixelSettings).set({ ingestKey: generateIngestKey(), rotatedAt: new Date() }).where(eq(pixelSettings.storeId, storeId));
    await audit("pixel.key_rotated", { storeId });
    revalidatePath("/attribution/pixel");
    return { ok: true, message: "New key. Replace the code of the custom pixel in Shopify with the new snippet." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
