import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import nodemailer from "nodemailer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import telegramOk from "./fixtures/telegram-send-ok.json";
import telegramError from "./fixtures/telegram-send-error.json";
import discordError from "./fixtures/discord-error.json";
import ollamaChat from "./fixtures/ollama-chat.json";
import openaiChat from "./fixtures/openai-chat.json";
import openaiError from "./fixtures/openai-error.json";
import anthropicMessages from "./fixtures/anthropic-messages.json";
import anthropicError from "./fixtures/anthropic-error.json";
import { addressClass, checkOutboundUrl, safeFetch } from "@/lib/outbound";
import { chatPayload, describeChannel, parseChannelInput, previewFor, sendToChannel, type Mailer } from "@/lib/notify/channels";
import { buildDigest, digestDue, evaluateAlerts, type AlertContext } from "@/lib/notify/format";
import { buildPrompt, requestSummary, summaryPayload, validateLlmBaseUrl, type SummaryFacts } from "@/lib/llm";
import { profitBridge } from "@/lib/metrics";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("outbound URL safety", () => {
  it("classifies private, metadata and public addresses", () => {
    for (const ip of ["10.1.2.3", "127.0.0.1", "192.168.1.10", "172.20.0.1", "100.64.1.1", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0"]) expect(addressClass(ip), ip).toBe("private");
    for (const ip of ["169.254.169.254", "fe80::1", "224.0.0.1", "255.255.255.255"]) expect(addressClass(ip), ip).toBe("metadata");
    for (const ip of ["1.1.1.1", "142.250.74.78", "2606:4700::1111"]) expect(addressClass(ip), ip).toBeNull();
  });

  it("judges IPv4-mapped and other IPv4-embedding IPv6 addresses by their IPv4 address, in every spelling", () => {
    const loopback = ["::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:7f00:1", "0000:0000:0000:0000:0000:FFFF:7F00:0001", "::ffff:0:127.0.0.1", "::ffff:0:7f00:1", "::127.0.0.1", "::7f00:1", "::ffff:7f00:1%eth0"];
    for (const ip of loopback) expect(addressClass(ip), ip).toBe("private");
    for (const ip of ["::ffff:a9fe:a9fe", "::ffff:169.254.169.254", "0:0:0:0:0:ffff:a9fe:a9fe", "::ffff:0:a9fe:a9fe", "::a9fe:a9fe"]) expect(addressClass(ip), ip).toBe("metadata");
    for (const ip of ["::ffff:a00:1", "::ffff:c0a8:101"]) expect(addressClass(ip), ip).toBe("private");
    expect(addressClass("::ffff:808:808")).toBeNull(); // 8.8.8.8
    for (const ip of ["fe80::1%25eth0", "FE80::1", "febf::1"]) expect(addressClass(ip), ip).toBe("metadata");
    for (const ip of ["fc00::1", "FD12:3456::1", "0::1", "0:0:0:0:0:0:0:0"]) expect(addressClass(ip), ip).toBe("private");
  });

  it("refuses IPv4-mapped IPv6 URLs, which new URL() rewrites to hex", () => {
    for (const u of ["http://[::ffff:127.0.0.1]:11434/", "https://[::ffff:7f00:1]/", "https://[::ffff:a9fe:a9fe]/latest/meta-data", "https://[0:0:0:0:0:ffff:a9fe:a9fe]/", "https://[::ffff:0:a9fe:a9fe]/"]) {
      expect(() => checkOutboundUrl(u, { allowHttp: true }), u).toThrow();
    }
    // With LAN access allowed (Ollama), loopback is fine but the metadata address still is not.
    expect(checkOutboundUrl("http://[::ffff:7f00:1]:11434/", { allowHttp: true, allowPrivate: true }).port).toBe("11434");
    expect(() => checkOutboundUrl("http://[::ffff:a9fe:a9fe]/", { allowHttp: true, allowPrivate: true })).toThrow();
  });

  it("refuses private hosts, plain http and credentials unless the policy allows them", () => {
    const bad = ["http://example.com/x", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest", "https://user:pw@example.com/", "https://localhost/", "https://nas.local/", "ftp://example.com/", "not a url"];
    for (const u of bad) expect(() => checkOutboundUrl(u), u).toThrow();
    expect(checkOutboundUrl("https://example.com/hook").hostname).toBe("example.com");
    // Ollama: http and LAN allowed, cloud metadata still blocked.
    const local = { allowHttp: true, allowPrivate: true };
    expect(checkOutboundUrl("http://127.0.0.1:11434", local).port).toBe("11434");
    expect(checkOutboundUrl("http://ollama.local:11434", local).hostname).toBe("ollama.local");
    expect(() => checkOutboundUrl("http://169.254.169.254/", local)).toThrow();
    expect(() => checkOutboundUrl("https://evil.example/", { allowHosts: ["hooks.slack.com"] })).toThrow(/hooks\.slack\.com/);
  });

  describe("safeFetch against a local server", () => {
    let server: Server;
    let base: string;
    beforeAll(async () => {
      server = createServer((req, res) => {
        if (req.url === "/redirect") return void res.writeHead(302, { Location: "http://169.254.169.254/" }).end();
        if (req.url === "/big") return void res.end("x".repeat(1_200_000));
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true, method: req.method }));
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));

    it("reaches a private address only when allowed", async () => {
      await expect(safeFetch()(`${base}/`)).rejects.toThrow();
      await expect(safeFetch({ allowHttp: true })(`${base}/`)).rejects.toThrow(/private/);
      const res = await safeFetch({ allowHttp: true, allowPrivate: true })(`${base}/`, { method: "POST", body: "{}" });
      expect(await res.json()).toEqual({ ok: true, method: "POST" });
    });

    it("checks every resolved address at connect time, not only literal IPs", async () => {
      const port = new URL(base).port;
      // A public-looking name that resolves to a private address (DNS rebinding) is refused.
      const rebinding = ((_host: string, _opts: object, cb: (e: null, a: { address: string; family: number }[]) => void) =>
        cb(null, [{ address: "127.0.0.1", family: 4 }])) as unknown as typeof import("node:dns").lookup;
      await expect(safeFetch({ allowHttp: true }, 5000, rebinding)(`http://profit-hooks.example:${port}/`)).rejects.toThrow(/resolves to a private/);
      const ok = await safeFetch({ allowHttp: true, allowPrivate: true }, 5000, rebinding)(`http://profit-hooks.example:${port}/`);
      expect(ok.status).toBe(200);
    });

    it("does not follow redirects and caps the response size", async () => {
      const policy = { allowHttp: true, allowPrivate: true };
      const res = await safeFetch(policy)(`${base}/redirect`);
      expect(res.status).toBe(302);
      await expect(safeFetch(policy)(`${base}/big`).then((r) => r.text())).rejects.toThrow(/too large/);
    });
  });
});

describe("notification channels", () => {
  it("accepts only real webhook hosts and well-formed Telegram and email settings", () => {
    expect(parseChannelInput("slack", { url: "https://hooks.slack.com/services/T1/B2/abc" })).toEqual({ kind: "slack", url: "https://hooks.slack.com/services/T1/B2/abc" });
    expect(() => parseChannelInput("slack", { url: "https://hooks.slack.com.evil.io/services/x" })).toThrow();
    expect(() => parseChannelInput("slack", { url: "http://hooks.slack.com/services/x" })).toThrow();
    expect(() => parseChannelInput("discord", { url: "https://discord.com/api/webhooks/123/abc/../../users" })).toThrow();
    expect(parseChannelInput("discord", { url: "https://discord.com/api/webhooks/123/abc-DEF" }).kind).toBe("discord");
    expect(() => parseChannelInput("telegram", { botToken: "nope", chatId: "1" })).toThrow(/bot token/);
    const tg = parseChannelInput("telegram", { botToken: "123456789:AAbbccddeeffgghhiijjkkllmmnnooppqq", chatId: "-1001234567890" });
    expect(describeChannel(tg)).toBe("chat -1001234567890 via bot 123456789");
    expect(parseChannelInput("email", { to: "a@x.com, b@y.org" })).toEqual({ kind: "email", to: ["a@x.com", "b@y.org"] });
    expect(() => parseChannelInput("email", { to: "not-an-address" })).toThrow();
  });

  it("never shows the secret part of a webhook", () => {
    expect(describeChannel({ kind: "slack", url: "https://hooks.slack.com/services/T1/B2/abcdefSECRET" })).toBe("hooks.slack.com/…/CRET");
  });

  it("formats monospaced messages within each service's limits", () => {
    const long = "x".repeat(5000);
    expect(String(chatPayload({ kind: "discord", url: "" }, long).content).length).toBeLessThanOrEqual(2000);
    expect(chatPayload({ kind: "telegram", botToken: "t", chatId: "1" }, "a<b & c")).toMatchObject({ text: "<pre>a&lt;b &amp; c</pre>", parse_mode: "HTML" });
    expect(previewFor("slack", "hi")).toBe("```hi```");
  });

  it("posts to Slack, Discord and Telegram and reports their errors without leaking the bot token", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const deps = (res: Response) => ({
      fetch: vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body)) });
        return res;
      }),
      mailer: null,
      from: "x",
    });
    await sendToChannel({ kind: "slack", url: "https://hooks.slack.com/services/T/B/k" }, "s", "hello", deps(new Response("ok")));
    expect(calls[0]).toEqual({ url: "https://hooks.slack.com/services/T/B/k", body: { text: "```hello```" } });

    const tg = { kind: "telegram" as const, botToken: "123456789:AAbbccddeeffgghhiijjkkllmmnnooppqq", chatId: "42" };
    await sendToChannel(tg, "s", "hello", deps(json(telegramOk)));
    expect(calls[1]!.url).toBe(`https://api.telegram.org/bot${tg.botToken}/sendMessage`);
    await expect(sendToChannel(tg, "s", "hello", deps(json(telegramError, 400)))).rejects.toThrow("Telegram answered 400: Bad Request: chat not found");
    const leaky = json({ ok: false, description: `bad token ${tg.botToken}` }, 401);
    await expect(sendToChannel(tg, "s", "hello", deps(leaky))).rejects.toThrow(/bad token •••$/);

    await sendToChannel({ kind: "discord", url: "https://discord.com/api/webhooks/1/a" }, "s", "hello", deps(new Response(null, { status: 204 })));
    await expect(sendToChannel({ kind: "discord", url: "https://discord.com/api/webhooks/1/a" }, "s", "x", deps(json(discordError, 404)))).rejects.toThrow("Unknown Webhook");
  });

  it("builds a real email with nodemailer (JSON transport, nothing sent)", async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true });
    let sent: { message: string } | undefined;
    const mailer: Mailer = { sendMail: async (m) => (sent = (await transport.sendMail(m)) as unknown as { message: string }) };
    await sendToChannel({ kind: "email", to: ["owner@example.com"] }, "Daily receipt", "Net profit  $1.00\n<b>", { fetch: vi.fn(), mailer, from: "OM <om@example.com>" });
    const msg = JSON.parse(sent!.message) as { subject: string; text: string; html: string; to: { address: string }[] };
    expect(msg.subject).toBe("Daily receipt");
    expect(msg.to[0]!.address).toBe("owner@example.com");
    expect(msg.html).toContain("&lt;b&gt;");
    await expect(sendToChannel({ kind: "email", to: ["a@b.co"] }, "s", "t", { fetch: vi.fn(), mailer: null, from: "x" })).rejects.toThrow(/SMTP_URL/);
  });
});

describe("daily digest and alerts", () => {
  const summary = { netRevenue: 4120.55, cogs: 1203.1, shippingCost: 402, paymentFees: 140.22, adSpend: 1310, fixedCosts: 387.95, netProfit: 677.28, orders: 61, mer: 3.1455, breakEvenRoas: 1.9 };

  it("renders a fixed-width plain-text receipt", () => {
    const text = buildDigest({
      appName: "OpenMargin",
      currency: "USD",
      day: "2026-12-01",
      summary,
      avg7NetProfit: 540.1,
      topProduct: { title: "Conical Burr Grinder", grossProfit: 812 },
      bottomProduct: { title: "Paper Filters (100)", grossProfit: 12.4 },
      losingCampaign: { name: "TikTok Ads (manual)", spend: 95, estimatedProfit: -41.5 },
      alerts: [{ kind: "profit_below", message: "Net profit $677.28 on 2026-12-01 is below $800.00." }],
    });
    const lines = text.split("\n");
    expect(lines[0]).toBe("OpenMargin daily receipt · Tue, 1 Dec 2026");
    expect(lines[2]).toBe(`${"Net revenue".padEnd(35)}$4,120.55`);
    expect(lines[6]).toBe(`${"Ad spend".padEnd(34)}-$1,310.00`);
    expect(lines[10]).toBe(`${"vs 7-day average".padEnd(30)}$540.10 (+25%)`);
    expect(lines).toContain("Orders 61 · MER 3.15x · break-even 1.90x");
    expect(text).toContain("Losing campaign: TikTok Ads (manual)");
    expect(text).toContain("! Net profit $677.28");
    for (const l of lines.slice(1, 11)) expect(l.length).toBeLessThanOrEqual(44);
  });

  const ctx: AlertContext = {
    currency: "USD",
    day: "2026-12-01",
    summary: { netProfit: 677.28, mer: 1.5, breakEvenRoas: 1.9, adSpend: 1310 },
    avg7AdSpend: 800,
    syncs: [
      { provider: "shopify", lastSuccessAt: new Date("2026-12-02T06:00:00Z"), lastStatus: "success" },
      { provider: "meta", lastSuccessAt: new Date("2026-11-30T06:00:00Z"), lastStatus: "success" },
    ],
    missingCogs: { count: 1, examples: ["Paper Filters (100)"] },
    now: new Date("2026-12-02T07:00:00Z"),
  };
  const all = (threshold: Partial<Record<string, number>> = {}) =>
    (["profit_below", "roas_below_breakeven", "spend_spike", "sync_failing", "missing_cogs"] as const).map((kind) => ({ kind, enabled: true, threshold: threshold[kind] ?? null }));

  it("fires each rule with a readable message", () => {
    const alerts = evaluateAlerts(all({ profit_below: 800 }), ctx);
    expect(alerts.map((a) => a.message)).toEqual([
      "Net profit $677.28 on 2026-12-01 is below $800.00.",
      "MER 1.50x on 2026-12-01 is below break-even 1.90x.",
      "Ad spend $1,310.00 on 2026-12-01 is 64% above the 7-day average of $800.00.",
      "Meta has not synced for more than 24 hours.",
      "1 variant sold without a unit cost (Paper Filters (100)).",
    ]);
  });

  it("stays quiet under the thresholds and for disabled rules", () => {
    const quiet = { ...ctx, summary: { netProfit: 900, mer: 2.5, breakEvenRoas: 1.9, adSpend: 900 }, syncs: [], missingCogs: { count: 0, examples: [] } };
    expect(evaluateAlerts(all({ profit_below: 800, spend_spike: 50 }), quiet)).toEqual([]);
    expect(evaluateAlerts(all({ profit_below: 800 }).map((r) => ({ ...r, enabled: false })), ctx)).toEqual([]);
    expect(evaluateAlerts([{ kind: "sync_failing", enabled: true, threshold: 72 }], ctx)).toEqual([]);
    expect(evaluateAlerts([{ kind: "sync_failing", enabled: true, threshold: null }], { ...ctx, syncs: [{ provider: "shopify", lastSuccessAt: ctx.now, lastStatus: "error", lastError: "401 Unauthorized" }] })[0]!.message).toBe(
      "Shopify sync failed: 401 Unauthorized",
    );
  });

  it("is due once a day, after the digest hour in the store's timezone", () => {
    const at = (iso: string) => new Date(iso);
    // 06:30 in New York: too early for a 7:00 digest.
    expect(digestDue(at("2026-12-02T11:30:00Z"), "America/New_York", 7, null)).toEqual({ due: false, day: "2026-12-01", reason: "Before the digest hour (7:00)." });
    expect(digestDue(at("2026-12-02T12:05:00Z"), "America/New_York", 7, null)).toEqual({ due: true, day: "2026-12-01" });
    expect(digestDue(at("2026-12-02T15:00:00Z"), "America/New_York", 7, "2026-12-01").due).toBe(false);
    // Just after midnight in Zurich it is already the next day.
    expect(digestDue(at("2026-12-02T23:30:00Z"), "Europe/Zurich", 0, "2026-12-01")).toEqual({ due: true, day: "2026-12-02" });
  });
});

describe("LLM summary", () => {
  const bridge = profitBridge(
    { orders: 100, netRevenue: 9000, refunds: 500, cogs: 2700, shippingCost: 700, paymentFees: 290, adSpend: 2800, fixedCosts: 900 },
    { orders: 120, netRevenue: 10_400, refunds: 650, cogs: 3150, shippingCost: 840, paymentFees: 330, adSpend: 3600, fixedCosts: 930 },
  );
  const facts: SummaryFacts = { currency: "USD", previousPeriod: { from: "2026-10-03", to: "2026-11-01" }, currentPeriod: { from: "2026-11-02", to: "2026-12-01" }, bridge };

  it("sends only aggregated numbers", () => {
    const payload = summaryPayload(facts);
    expect(Object.keys(payload)).toEqual(["currency", "previous_period", "current_period", "net_profit", "effects_on_profit"]);
    expect(payload.effects_on_profit).toHaveLength(8);
    expect(JSON.stringify(payload)).not.toMatch(/order_id|customer|email|gid:/i);
    expect(buildPrompt(facts).user).toContain('"change": -60');
  });

  const call = async (provider: "ollama" | "openai" | "anthropic", res: Response) => {
    const fetch = vi.fn(async () => res);
    const out = await requestSummary({ provider, baseUrl: provider === "ollama" ? "http://127.0.0.1:11434/" : "https://api.example.com/v1", model: "m", apiKey: "sk-test-SECRETKEY" }, facts, fetch);
    return { out, fetch };
  };

  it("talks to Ollama, OpenAI- and Anthropic-compatible endpoints", async () => {
    const o = await call("ollama", json(ollamaChat));
    expect(o.out).toBe("Net profit fell mainly because ad spend rose faster than orders.");
    expect((o.fetch.mock.calls[0] as unknown as [string])[0]).toBe("http://127.0.0.1:11434/api/chat");
    expect(JSON.parse(String((o.fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ model: "m", stream: false });

    const a = await call("openai", json(openaiChat));
    expect(a.out).toContain("sold more orders");
    const [urlA, initA] = a.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(urlA).toBe("https://api.example.com/v1/chat/completions");
    expect((initA.headers as Record<string, string>).Authorization).toBe("Bearer sk-test-SECRETKEY");

    const c = await call("anthropic", json(anthropicMessages));
    expect(c.out).toContain("grinder supplier");
    const [urlC, initC] = c.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(urlC).toBe("https://api.example.com/v1/v1/messages");
    expect((initC.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
  });

  it("reports provider errors without echoing the API key", async () => {
    const err = await call("openai", json(openaiError, 401)).catch((e: Error) => e);
    expect(String(err)).toContain("OpenAI-compatible answered 401: Incorrect API key provided: •••.");
    expect(String(err)).not.toContain("SECRETKEY");
    await expect(call("anthropic", json(anthropicError, 529))).rejects.toThrow("Anthropic-compatible answered 529: Overloaded");
    await expect(call("ollama", json({ message: { content: "" } }))).rejects.toThrow("no text");
  });

  it("allows local Ollama URLs but only public https for hosted APIs", () => {
    expect(validateLlmBaseUrl("ollama", "http://192.168.1.20:11434/")).toBe("http://192.168.1.20:11434");
    expect(() => validateLlmBaseUrl("openai", "http://192.168.1.20:8000/v1")).toThrow();
    expect(() => validateLlmBaseUrl("openai", "https://10.0.0.5/v1")).toThrow();
    expect(() => validateLlmBaseUrl("ollama", "http://169.254.169.254")).toThrow();
    expect(validateLlmBaseUrl("anthropic", "https://api.anthropic.com")).toBe("https://api.anthropic.com");
  });
});
