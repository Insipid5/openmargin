"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { ALERT_KINDS, alertRules, CHANNEL_KINDS, notificationChannels, settings } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { currentStoreId } from "@/lib/stores";
import { encrypt } from "@/lib/crypto";
import { appSecret } from "@/lib/env";
import { describeChannel, parseChannelInput } from "@/lib/notify/channels";
import { sendTestMessage } from "@/lib/notify/send";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

const digestSchema = z.object({
  digestEnabled: z.boolean(),
  digestHour: z.coerce.number().int().min(0, "Hour is 0–23").max(23, "Hour is 0–23"),
});

/** Digest on/off, send hour, and the five alert rules. */
export async function saveDigestSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const input = digestSchema.parse({ digestEnabled: form.get("digestEnabled") === "on", digestHour: form.get("digestHour") });
    const rules = ALERT_KINDS.map((kind) => {
      const raw = String(form.get(`threshold[${kind}]`) ?? "").trim();
      const threshold = raw === "" ? null : Number(raw);
      if (threshold !== null && (!Number.isFinite(threshold) || Math.abs(threshold) > 1e9)) throw new Error(`The threshold for ${kind.replace(/_/g, " ")} must be a number.`);
      return { kind, enabled: form.get(`enabled[${kind}]`) === "on", threshold };
    });
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.insert(settings).values({ id: storeId, ...input }).onConflictDoUpdate({ target: settings.id, set: input });
    for (const r of rules) {
      await db
        .insert(alertRules)
        .values({ ...r, storeId })
        .onConflictDoUpdate({ target: [alertRules.storeId, alertRules.kind], set: { enabled: r.enabled, threshold: r.threshold } });
    }
    await audit("settings.digest", { storeId, detail: `digest ${input.digestEnabled ? "on" : "off"} at ${input.digestHour}:00` });
    revalidatePath("/digest");
    return { ok: true, message: "Saved. The cron route sends the digest once a day after this hour." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function addChannelAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const kind = z.enum(CHANNEL_KINDS).parse(form.get("kind"));
    const config = parseChannelInput(kind, {
      url: form.get("url")?.toString(),
      botToken: form.get("botToken")?.toString(),
      chatId: form.get("chatId")?.toString(),
      to: form.get("to")?.toString(),
    });
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.insert(notificationChannels).values({ storeId, kind, display: describeChannel(config), encryptedConfig: encrypt(JSON.stringify(config), appSecret()) });
    await audit("channel.added", { storeId, detail: `${kind} ${describeChannel(config)}` });
    revalidatePath("/digest");
    return { ok: true, message: "Channel added. Use Send test to check it." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function setChannelEnabledAction(id: number, enabled: boolean): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.update(notificationChannels).set({ enabled }).where(and(eq(notificationChannels.storeId, storeId), eq(notificationChannels.id, id)));
    await audit(enabled ? "channel.on" : "channel.off", { storeId, detail: `channel ${id}` });
    revalidatePath("/digest");
    return { ok: true, message: enabled ? "Turned on." : "Turned off." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteChannelAction(id: number): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.delete(notificationChannels).where(and(eq(notificationChannels.storeId, storeId), eq(notificationChannels.id, id)));
    await audit("channel.deleted", { storeId, detail: `channel ${id}` });
    revalidatePath("/digest");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Sends yesterday's digest to one channel now. Refused in the demo (requireAdmin). */
export async function sendTestAction(id: number): Promise<ActionState> {
  try {
    await requireAdmin();
    const result = await sendTestMessage(await getDb(), await currentStoreId(), id);
    revalidatePath("/digest");
    return result.ok ? { ok: true, message: "Sent. Check the channel." } : { error: result.error };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
