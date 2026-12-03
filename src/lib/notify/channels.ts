import type { ChannelKind } from "@/db/schema";
import type { FetchLike } from "@/lib/http";
import { checkOutboundUrl, OutboundError } from "@/lib/outbound";

export type ChannelConfig =
  | { kind: "slack"; url: string }
  | { kind: "discord"; url: string }
  | { kind: "telegram"; botToken: string; chatId: string }
  | { kind: "email"; to: string[] };

export const SLACK_HOSTS = ["hooks.slack.com"] as const;
export const DISCORD_HOSTS = ["discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"] as const;
export const TELEGRAM_API = "https://api.telegram.org";

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+$/;

/** Checks what the user typed for a channel and returns the config to encrypt. Throws a readable message. */
export function parseChannelInput(kind: ChannelKind, input: Record<string, string | undefined>): ChannelConfig {
  switch (kind) {
    case "slack": {
      const url = checkOutboundUrl((input.url ?? "").trim(), { allowHosts: SLACK_HOSTS });
      if (!/^\/(services|triggers)\//.test(url.pathname)) throw new OutboundError("Paste a Slack incoming webhook URL (https://hooks.slack.com/services/…).");
      return { kind, url: url.toString() };
    }
    case "discord": {
      const url = checkOutboundUrl((input.url ?? "").trim(), { allowHosts: DISCORD_HOSTS });
      if (!/^\/api\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)) throw new OutboundError("Paste a Discord webhook URL (https://discord.com/api/webhooks/…).");
      return { kind, url: url.toString() };
    }
    case "telegram": {
      const botToken = (input.botToken ?? "").trim();
      const chatId = (input.chatId ?? "").trim();
      if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(botToken)) throw new OutboundError("The bot token looks like 123456789:AA… (from @BotFather).");
      if (!/^-?\d{3,}$|^@[A-Za-z][A-Za-z0-9_]{4,}$/.test(chatId))
        throw new OutboundError("The chat ID is a number such as 123456789 or -1001234567890, or a @channelname.");
      return { kind, botToken, chatId };
    }
    case "email": {
      const to = (input.to ?? "")
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const valid = to.every((a) => EMAIL.test(a) && a.split("@")[1]!.includes("."));
      if (to.length === 0 || to.length > 10 || !valid) throw new OutboundError("Enter one to ten email addresses, separated by commas.");
      return { kind, to };
    }
  }
}

/** What the channel list shows: enough to recognise the destination, never the secret part. */
export function describeChannel(c: ChannelConfig): string {
  switch (c.kind) {
    case "slack":
    case "discord": {
      const u = new URL(c.url);
      return `${u.hostname}/…/${u.pathname.replace(/\/$/, "").slice(-4)}`;
    }
    case "telegram":
      return `chat ${c.chatId} via bot ${c.botToken.split(":")[0]}`;
    case "email":
      return c.to.join(", ");
  }
}

export const CHANNEL_LABEL: Record<ChannelKind, string> = { email: "Email", slack: "Slack", discord: "Discord", telegram: "Telegram" };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The request body each chat service expects for a monospaced message. */
export function chatPayload(c: Exclude<ChannelConfig, { kind: "email" }>, text: string): Record<string, unknown> {
  switch (c.kind) {
    case "slack":
      return { text: "```" + clip(text, 3800) + "```" };
    case "discord":
      // Discord caps content at 2000 characters, including the code fence.
      return { content: "```\n" + clip(text, 1980) + "\n```", allowed_mentions: { parse: [] } };
    case "telegram":
      return { chat_id: c.chatId, text: `<pre>${escapeHtml(clip(text, 4000))}</pre>`, parse_mode: "HTML", disable_web_page_preview: true };
  }
}

/** How a message will look in each kind of channel, for previews. */
export function previewFor(kind: ChannelKind, text: string): string {
  if (kind === "email") return text;
  const fake = { slack: { kind: "slack" as const, url: "" }, discord: { kind: "discord" as const, url: "" }, telegram: { kind: "telegram" as const, botToken: "", chatId: "0" } }[kind];
  const body = chatPayload(fake, text);
  return String(body.text ?? body.content);
}

export interface Mailer {
  sendMail(message: { from: string; to: string[]; subject: string; text: string; html: string }): Promise<unknown>;
}

export interface SendDeps {
  fetch: FetchLike;
  /** Null when email is not configured. */
  mailer: Mailer | null;
  /** Why email is not set up, for the error message. */
  mailProblem?: string;
  from: string;
}

/** Sends one message to one channel. Throws with the service's error on failure. */
export async function sendToChannel(c: ChannelConfig, subject: string, text: string, deps: SendDeps): Promise<void> {
  if (c.kind === "email") {
    if (!deps.mailer) throw new Error(deps.mailProblem ?? "Email is not set up: set RESEND_API_KEY or BREVO_API_KEY (or SMTP_URL) and SMTP_FROM (docs/environment.md).");
    await deps.mailer.sendMail({
      from: deps.from,
      to: c.to,
      subject,
      text,
      html: `<pre style="font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${escapeHtml(text)}</pre>`,
    });
    return;
  }
  const url = c.kind === "telegram" ? `${TELEGRAM_API}/bot${c.botToken}/sendMessage` : c.url;
  const res = await deps.fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(chatPayload(c, text)) });
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.text();
      try {
        const parsed = JSON.parse(body) as { description?: string; message?: string };
        detail = parsed.description ?? parsed.message ?? body;
      } catch {
        detail = body;
      }
    } catch {
      /* status only */
    }
    if (c.kind === "telegram") detail = detail.replaceAll(c.botToken, "•••");
    throw new Error(`${CHANNEL_LABEL[c.kind]} answered ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
}
