"use server";

import { and, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { apiTokens, settings } from "@/db/schema";
import { apiRange, profitChange } from "@/lib/api/service";
import { generateApiToken } from "@/lib/api/tokens";
import { isDemo, requireAdmin, requireViewer } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { currentStoreId } from "@/lib/stores";
import { encrypt } from "@/lib/crypto";
import { decryptSecret } from "@/lib/secrets";
import { getSettings } from "@/lib/data";
import { appSecret } from "@/lib/env";
import { DEMO_SUMMARY_LABEL, LLM_DEFAULTS, llmPolicy, requestSummary, validateLlmBaseUrl, type LlmProvider } from "@/lib/llm";
import { safeFetch } from "@/lib/outbound";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

export interface TokenState extends ActionState {
  /** The new token, returned once and never stored in plain text. */
  token?: string;
}

export async function createApiTokenAction(_: TokenState, form: FormData): Promise<TokenState> {
  try {
    const viewer = await requireAdmin();
    const name = z.string().trim().min(1, "Give the token a name, e.g. Claude Desktop").max(80).parse(form.get("name"));
    const storeId = await currentStoreId();
    // "all": every store the creator can see, checked again on every request.
    const scope = form.get("scope") === "all" && viewer.allStores ? null : storeId;
    const t = generateApiToken();
    const db = await getDb();
    await db.insert(apiTokens).values({ name, tokenHash: t.hash, prefix: t.prefix, storeId: scope, createdBy: viewer.user?.id ?? null });
    await audit("token.created", { storeId, detail: `${name} (${scope === null ? "all stores" : `store ${scope}`})` });
    revalidatePath("/settings/api");
    return { ok: true, message: "Copy the token now: it is shown only once.", token: t.token };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function revokeApiTokenAction(id: number): Promise<ActionState> {
  try {
    const viewer = await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    // Only tokens listed for this store: scoped to it, or (for viewers who see every store) to all stores.
    const done = await db
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiTokens.id, id), viewer.allStores ? or(eq(apiTokens.storeId, storeId), isNull(apiTokens.storeId)) : eq(apiTokens.storeId, storeId)))
      .returning({ id: apiTokens.id });
    if (!done.length) return { error: "That token is not one of this store's tokens." };
    await audit("token.revoked", { storeId, detail: `token ${id}` });
    revalidatePath("/settings/api");
    return { ok: true, message: "Revoked. Requests with this token now get 401." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

const llmSchema = z.object({
  provider: z.enum(["off", "ollama", "openai", "anthropic"]),
  baseUrl: z.string().trim().max(500).optional(),
  model: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(500).optional(),
});

/** Saves the summary provider. A blank key keeps the stored one; the key is encrypted with APP_SECRET. */
export async function saveLlmSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const input = llmSchema.parse(Object.fromEntries(form));
    const storeId = await currentStoreId();
    const db = await getDb();
    if (input.provider === "off") {
      await db.update(settings).set({ llmProvider: "off" }).where(eq(settings.id, storeId));
      await audit("settings.summary", { storeId, detail: "off" });
      revalidatePath("/profit-change");
      return { ok: true, message: "Summaries are off. Nothing is sent anywhere." };
    }
    const provider = input.provider as LlmProvider;
    const defaults = LLM_DEFAULTS[provider];
    const baseUrl = validateLlmBaseUrl(provider, input.baseUrl || defaults.baseUrl);
    const model = input.model || defaults.model;
    const current = await getSettings();
    const llmEncryptedKey = input.apiKey ? encrypt(input.apiKey, appSecret()) : current.llmProvider === provider ? current.llmEncryptedKey : null;
    if (defaults.needsKey && !llmEncryptedKey) throw new Error("Paste an API key for this provider.");
    await db.update(settings).set({ llmProvider: provider, llmBaseUrl: baseUrl, llmModel: model, llmEncryptedKey }).where(eq(settings.id, storeId));
    await audit("settings.summary", { storeId, detail: `${provider} ${model}` });
    revalidatePath("/profit-change");
    return { ok: true, message: `Saved. Summaries use ${defaults.label} (${model}).` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export interface SummaryState extends ActionState {
  summary?: string;
  label?: string;
}

/** Asks the configured model to narrate the profit bridge. Only aggregated numbers are sent. The demo returns a canned example. */
export async function explainProfitChangeAction(_: SummaryState, form: FormData): Promise<SummaryState> {
  try {
    await requireViewer();
    const range = await apiRange({ range: form.get("range") || undefined, from: form.get("from") || undefined, to: form.get("to") || undefined });
    const change = await profitChange(range);
    if (isDemo()) {
      const top = [...change.bridge.steps].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents)).slice(0, 2);
      return {
        ok: true,
        label: DEMO_SUMMARY_LABEL,
        summary: `${change.explanation} In a real store a local model or your own API key would phrase this; here it is a fixed example. The biggest movers were ${top
          .map((s) => s.label.toLowerCase())
          .join(" and ")}, so start there: check whether the change in ${top[0]?.label.toLowerCase() ?? "volume"} is a trend or a one-off.`,
      };
    }
    await requireAdmin();
    const s = await getSettings();
    if (s.llmProvider === "off" || !s.llmBaseUrl || !s.llmModel) throw new Error("Pick a summary provider below first. Summaries are off by default.");
    const provider = s.llmProvider as LlmProvider;
    const summary = await requestSummary(
      { provider, baseUrl: s.llmBaseUrl, model: s.llmModel, apiKey: s.llmEncryptedKey ? decryptSecret(s.llmEncryptedKey) : null },
      { currency: s.currency, previousPeriod: change.previousRange, currentPeriod: { from: change.range.from, to: change.range.to }, bridge: change.bridge },
      safeFetch(llmPolicy(provider), 60_000),
    );
    return { ok: true, summary, label: `Written by ${LLM_DEFAULTS[provider].label} (${s.llmModel}) from the numbers above.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
