"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { adIngest, HOME_PAGES, IMPORT_TARGETS, settings } from "@/db/schema";
import { generateAdIngestKey, hashAdIngestKey } from "@/lib/ads-ingest/ingest";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { encrypt } from "@/lib/crypto";
import { appSecret } from "@/lib/env";
import { savePrefs, updateSetupState } from "@/lib/prefs";
import { OPTIONAL_STEPS, type SetupStepId } from "@/lib/setup/checks";
import { currentStoreId } from "@/lib/stores";
import { ImportError, runImport, undoLastImport, type ImportResult } from "@/lib/switch/apply";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) =>
  err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.";

/* ------------------------------------------------------------------ Today: goal and start page */

const goalSchema = z.object({
  goal: z.preprocess((v) => (typeof v === "string" ? v.trim().replace(/[\s,]/g, "") : v), z.union([z.literal(""), z.coerce.number().min(-1e9).max(1e10)])),
});

/** Monthly net profit goal; an empty field removes it. */
export async function saveGoalAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const { goal } = goalSchema.parse({ goal: form.get("goal") ?? "" });
    const storeId = await currentStoreId();
    const value = goal === "" ? null : Math.round(goal * 100) / 100;
    await savePrefs(storeId, { monthlyProfitGoal: value });
    await audit("prefs.goal", { storeId, detail: value === null ? "removed" : String(value) });
    revalidatePath("/", "layout");
    return { ok: true, message: value === null ? "Goal removed." : "Goal saved. Today and the daily digest show the pace." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Where "/" lands for this store: the Overview or Today. */
export async function setHomePageAction(page: string): Promise<ActionState> {
  try {
    await requireAdmin();
    const home = z.enum(HOME_PAGES).parse(page);
    const storeId = await currentStoreId();
    await savePrefs(storeId, { homePage: home });
    await audit("prefs.home", { storeId, detail: home });
    revalidatePath("/", "layout");
    return { ok: true, message: home === "today" ? "Today is now the start page." : "The Overview is now the start page." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/* ------------------------------------------------------------------ Guided setup */

const basicsSchema = z.object({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency is a three-letter code such as EUR"),
  timezone: z
    .string()
    .trim()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone, e.g. Europe/Berlin"),
});

/** Step 1: the store's currency and time zone, confirmed. */
export async function saveStoreBasicsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const input = basicsSchema.parse({ currency: form.get("currency"), timezone: form.get("timezone") });
    const storeId = await currentStoreId();
    const db = await getDb();
    await db
      .insert(settings)
      .values({ id: storeId, ...input, updatedAt: new Date() })
      .onConflictDoUpdate({ target: settings.id, set: { ...input, updatedAt: new Date() } });
    await updateSetupState(storeId, (s) => ({ ...s, startedAt: s.startedAt ?? new Date().toISOString() }));
    await audit("setup.store", { storeId, detail: `${input.currency}, ${input.timezone}` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Skips an optional step (or takes the skip back). */
export async function skipSetupStepAction(step: string, skip: boolean): Promise<ActionState> {
  try {
    await requireAdmin();
    if (!(OPTIONAL_STEPS as readonly string[]).includes(step)) throw new Error("This step cannot be skipped.");
    const storeId = await currentStoreId();
    await updateSetupState(storeId, (s) => {
      const skipped = new Set(s.skipped ?? []);
      if (skip) skipped.add(step as SetupStepId);
      else skipped.delete(step);
      return { ...s, startedAt: s.startedAt ?? new Date().toISOString(), skipped: [...skipped] };
    });
    revalidatePath("/setup");
    return { ok: true, message: skip ? "Skipped. Come back any time." : "Back on the list." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** The last step: setup marked finished, on to Today. */
export async function finishSetupAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    await updateSetupState(storeId, (s) => ({ ...s, finishedAt: new Date().toISOString() }));
    await audit("setup.finished", { storeId });
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect("/today");
}

/* ------------------------------------------------------------------ Google Ads Script ingest key */

/** Creates (or replaces) the store's write-only ingest key. A replaced key stops the old script at once. */
export async function rotateAdIngestKeyAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    const key = generateAdIngestKey();
    const row = { storeId, keyHash: hashAdIngestKey(key), encryptedKey: encrypt(key, appSecret()) };
    const [existing] = await db.select({ storeId: adIngest.storeId }).from(adIngest).where(eq(adIngest.storeId, storeId));
    if (existing)
      await db
        .update(adIngest)
        .set({ ...row, rotatedAt: new Date(), lastError: null })
        .where(eq(adIngest.storeId, storeId));
    else await db.insert(adIngest).values(row);
    await audit(existing ? "ads.ingest_key_rotated" : "ads.ingest_key_created", { storeId });
    revalidatePath("/ad-spend");
    return {
      ok: true,
      message: existing ? "New key. Paste the new script into Google Ads; the old one is refused from now on." : "Script ready. Copy it into Google Ads.",
    };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/* ------------------------------------------------------------------ Import */

const importSchema = z.object({
  text: z.string().min(1, "Choose a file first.").max(2_000_000, "The file is larger than 2 MB. Split it and import the parts."),
  target: z.enum(IMPORT_TARGETS),
  presetId: z.string().max(60).nullable(),
  mapping: z.record(z.string().max(40), z.number().int().min(0).max(500).nullable()),
  options: z.object({
    channel: z.enum(["google", "tiktok", "bing", "pinterest", "other"]).nullable().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .optional(),
    dateOrder: z.enum(["auto", "dmy", "mdy"]).optional(),
    effectiveFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  }),
  fileName: z.string().max(200).nullable().optional(),
});

export type ImportPayload = z.input<typeof importSchema>;
export type ImportState = { ok?: boolean; error?: string; result?: ImportResult; committed?: boolean };

async function doImport(payload: ImportPayload, commit: boolean): Promise<ImportState> {
  try {
    const viewer = await requireAdmin();
    const input = importSchema.parse(payload);
    const storeId = await currentStoreId();
    const db = await getDb();
    const result = await runImport(db, storeId, input, { commit, userId: viewer.user?.id ?? null });
    if (commit) {
      await audit("import.done", {
        storeId,
        detail: `${input.target}${input.presetId ? ` (${input.presetId})` : ""}: ${result.added} added, ${result.changed} changed, ${result.unchanged} unchanged, ${result.skipped.length} skipped`,
      });
      revalidatePath("/", "layout");
    }
    return { ok: true, result, committed: commit };
  } catch (err) {
    if (err instanceof ImportError) return { error: err.message };
    return { error: errorMessage(err) };
  }
}

/** Dry run: what an import would add, change and skip. Writes nothing. */
export async function checkImportAction(payload: ImportPayload): Promise<ImportState> {
  return doImport(payload, false);
}

export async function commitImportAction(payload: ImportPayload): Promise<ImportState> {
  return doImport(payload, true);
}

/** Puts back what the latest import replaced. */
export async function undoImportAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    const undone = await undoLastImport(db, storeId);
    if (!undone) return { error: "There is no import to undo." };
    await audit("import.undone", { storeId, detail: `batch ${undone.batchId} (${undone.target})` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Undone. Everything that import changed is back as it was." };
  } catch (err) {
    if (err instanceof ImportError) return { error: err.message };
    return { error: errorMessage(err) };
  }
}
