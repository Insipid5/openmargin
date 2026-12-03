import type { FetchLike } from "@/lib/http";
import type { ProfitBridge } from "@/lib/metrics/bridge";
import { checkOutboundUrl, OutboundError, type OutboundPolicy } from "@/lib/outbound";

/**
 * Optional plain-language summary of a profit change. Off by default. Only the
 * aggregated bridge numbers below are sent: no orders, customers, products or names.
 */

/** HOSTED=true: see src/lib/env.ts. Read here directly so this module stays free of server-only imports. */
const HOSTED = process.env.HOSTED === "1" || process.env.HOSTED?.toLowerCase() === "true";

export type LlmProvider = "ollama" | "openai" | "anthropic";

export interface LlmConfig {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
}

export const LLM_DEFAULTS: Record<LlmProvider, { label: string; baseUrl: string; model: string; needsKey: boolean }> = {
  ollama: { label: "Ollama (local)", baseUrl: "http://127.0.0.1:11434", model: "llama3.2", needsKey: false },
  openai: { label: "OpenAI-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", needsKey: true },
  anthropic: { label: "Anthropic-compatible", baseUrl: "https://api.anthropic.com", model: "claude-haiku-4-5", needsKey: true },
};

/** Ollama runs on your own machine or network, so it may use http and private addresses. Hosted APIs must be public https. */
export function llmPolicy(provider: LlmProvider, hosted = HOSTED): OutboundPolicy {
  // On a hosted instance the person typing the URL does not own the network the server
  // runs in, so the Ollama exception is off: only public https endpoints are reachable.
  return provider === "ollama" && !hosted ? { allowHttp: true, allowPrivate: true } : {};
}

export function validateLlmBaseUrl(provider: LlmProvider, raw: string, hosted = HOSTED): string {
  const url = checkOutboundUrl(raw.trim(), llmPolicy(provider, hosted));
  if (url.search || url.hash) throw new OutboundError("Leave query strings out of the base URL.");
  return url.toString().replace(/\/+$/, "");
}

export interface SummaryFacts {
  currency: string;
  previousPeriod: { from: string; to: string };
  currentPeriod: { from: string; to: string };
  bridge: ProfitBridge;
}

/** The only data that leaves the server: period dates, currency and the bridge totals. */
export function summaryPayload(f: SummaryFacts) {
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    currency: f.currency,
    previous_period: f.previousPeriod,
    current_period: f.currentPeriod,
    net_profit: { previous: r(f.bridge.previous.netProfit), current: r(f.bridge.current.netProfit), change: r(f.bridge.change.value) },
    effects_on_profit: f.bridge.steps.map((s) => ({ driver: s.label, effect: r(s.value), previous: r(s.previous), current: r(s.current) })),
  };
}

export const SYSTEM_PROMPT =
  "You explain changes in an online store's net profit to its owner. Use only the numbers given. " +
  "Do not invent causes that the numbers do not show. Write 3 or 4 plain sentences, no lists, no headings. " +
  "Name the two or three drivers with the largest effect and say what to check next.";

export function buildPrompt(f: SummaryFacts): { system: string; user: string } {
  return {
    system: SYSTEM_PROMPT,
    user: `Net profit bridge between two periods (effects add up to the change in net profit; positive means profit went up):\n${JSON.stringify(summaryPayload(f), null, 2)}`,
  };
}

/** Asks the configured provider for the summary. `fetch` must enforce the outbound policy (safeFetch in production). */
export async function requestSummary(config: LlmConfig, facts: SummaryFacts, fetch: FetchLike): Promise<string> {
  const { system, user } = buildPrompt(facts);
  const base = config.baseUrl.replace(/\/+$/, "");
  let res: Response;
  if (config.provider === "ollama") {
    res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, stream: false, options: { temperature: 0.2 }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
  } else if (config.provider === "openai") {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey ?? ""}` },
      body: JSON.stringify({ model: config.model, temperature: 0.2, max_tokens: 400, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
  } else {
    res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": config.apiKey ?? "", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: config.model, max_tokens: 400, temperature: 0.2, system, messages: [{ role: "user", content: user }] }),
    });
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 200);
    try {
      const j = JSON.parse(text) as { error?: string | { message?: string } };
      detail = typeof j.error === "string" ? j.error : (j.error?.message ?? detail);
    } catch {
      /* keep the raw text */
    }
    if (config.apiKey) detail = detail.replaceAll(config.apiKey, "•••");
    throw new Error(`${LLM_DEFAULTS[config.provider].label} answered ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  let out: string | undefined;
  try {
    const j = JSON.parse(text) as {
      message?: { content?: string };
      choices?: { message?: { content?: string } }[];
      content?: { type?: string; text?: string }[];
    };
    out =
      config.provider === "ollama"
        ? j.message?.content
        : config.provider === "openai"
          ? j.choices?.[0]?.message?.content
          : j.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  } catch {
    /* handled below */
  }
  if (!out?.trim()) throw new Error("The model returned no text.");
  return out.trim().slice(0, 2000);
}

/** Shown in demo mode instead of calling a model. */
export const DEMO_SUMMARY_LABEL = "Example summary (demo): no model was called.";
