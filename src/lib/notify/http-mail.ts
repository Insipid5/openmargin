import type { Mailer } from "./channels";

/*
 * Email over an HTTPS API, for hosts that block SMTP ports (Railway's Free, Trial and Hobby plans).
 * Same variables as OpenMargin Cloud control: RESEND_API_KEY or BREVO_API_KEY, and the sender in
 * SMTP_FROM or MAIL_FROM. Keys are never logged or put into error messages.
 */

type Message = Parameters<Mailer["sendMail"]>[0];

async function failure(service: string, res: Response): Promise<Error> {
  let detail = "";
  try {
    const b = (await res.json()) as { message?: unknown };
    if (typeof b?.message === "string") detail = `: ${b.message.slice(0, 200)}`;
  } catch {
    /* not JSON */
  }
  return new Error(`${service} answered HTTP ${res.status}${detail}`);
}

/** "Name <a@b.c>" or "a@b.c" → parts. */
export function parseFrom(from: string): { name?: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  if (m) return { name: m[1]?.replace(/^"|"$/g, "") || undefined, email: (m[2] ?? "").trim() };
  return { email: from.trim() };
}

/** Resend (https://resend.com/docs/api-reference/emails/send-email); sends only from a verified domain. */
export function resendMailer(apiKey: string, fetchImpl: typeof fetch = fetch, endpoint = "https://api.resend.com/emails"): Mailer {
  return {
    async sendMail(m: Message) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: m.from, to: m.to, subject: m.subject, text: m.text, html: m.html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw await failure("Resend", res);
    },
  };
}

/** Brevo (https://developers.brevo.com/reference/sendtransacemail); one verified sender address is enough. */
export function brevoMailer(apiKey: string, fetchImpl: typeof fetch = fetch, endpoint = "https://api.brevo.com/v3/smtp/email"): Mailer {
  return {
    async sendMail(m: Message) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sender: parseFrom(m.from), to: m.to.map((email) => ({ email })), subject: m.subject, textContent: m.text, htmlContent: m.html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw await failure("Brevo", res);
    },
  };
}

export interface MailSettings {
  resendApiKey?: string;
  brevoApiKey?: string;
  smtpUrl?: string;
  from?: string;
}

/** Which way email goes out: Resend, then Brevo, then SMTP (the same order as Cloud control). */
export function mailTransport(s: MailSettings): "resend" | "brevo" | "smtp" | null {
  if (s.resendApiKey) return "resend";
  if (s.brevoApiKey) return "brevo";
  if (s.smtpUrl) return "smtp";
  return null;
}

/** Why email cannot be sent with these settings, or null when it can. */
export function mailProblem(s: MailSettings): string | null {
  const how = mailTransport(s);
  if (!how) return "Email is not set up: set RESEND_API_KEY or BREVO_API_KEY (or SMTP_URL) and SMTP_FROM (docs/environment.md).";
  if (how !== "smtp" && !s.from) return `${how === "resend" ? "RESEND_API_KEY" : "BREVO_API_KEY"} needs a sender: set SMTP_FROM (or MAIL_FROM) to an address the provider has verified.`;
  return null;
}
