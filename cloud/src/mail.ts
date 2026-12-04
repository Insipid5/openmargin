/**
 * Customer emails over an HTTPS API (Resend: RESEND_API_KEY; Brevo: BREVO_API_KEY) or SMTP (SMTP_URL).
 * Railway's Hobby plan blocks outbound SMTP ports, so use an API there. DRY_RUN without any logs the
 * subject and recipient only.
 */
import nodemailer, { type Transporter } from "nodemailer";
import type { Config } from "./config.js";
import type { Logger } from "./log.js";
import type { Customer } from "./store.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;
  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(smtpUrl);
  }
  async send(mail: Mail) {
    await this.transport.sendMail({ from: this.from, to: mail.to, subject: mail.subject, text: mail.text });
  }
}

/** Resend HTTPS API (https://resend.com/docs/api-reference/emails/send-email). The key is never logged. */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly endpoint = "https://api.resend.com/emails",
  ) {}
  async send(mail: Mail) {
    const res = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: this.from, to: [mail.to], subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const b = (await res.json()) as { message?: unknown };
        if (typeof b?.message === "string") detail = `: ${b.message.slice(0, 200)}`;
      } catch {
        /* not JSON */
      }
      throw new Error(`Resend answered HTTP ${res.status}${detail}`);
    }
  }
}

/** "Name <a@b.c>" or "a@b.c" → parts. */
export function parseFrom(from: string): { name?: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  if (m) return { name: m[1]?.replace(/^"|"$/g, "") || undefined, email: (m[2] ?? "").trim() };
  return { email: from.trim() };
}

/**
 * Brevo transactional API (https://developers.brevo.com/reference/sendtransacemail). Brevo lets a
 * single verified sender address (e.g. a Gmail address) send without owning a domain. Key never logged.
 */
export class BrevoMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly endpoint = "https://api.brevo.com/v3/smtp/email",
  ) {}
  async send(mail: Mail) {
    const sender = parseFrom(this.from);
    const res = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: { "api-key": this.apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender, to: [{ email: mail.to }], subject: mail.subject, textContent: mail.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const b = (await res.json()) as { message?: unknown };
        if (typeof b?.message === "string") detail = `: ${b.message.slice(0, 200)}`;
      } catch {
        /* not JSON */
      }
      throw new Error(`Brevo answered HTTP ${res.status}${detail}`);
    }
  }
}

export function makeMailer(mail: { resendApiKey?: string; brevoApiKey?: string; smtpUrl?: string; from: string }, log?: Logger): Mailer {
  if (mail.resendApiKey) return new ResendMailer(mail.resendApiKey, mail.from);
  if (mail.brevoApiKey) return new BrevoMailer(mail.brevoApiKey, mail.from);
  if (mail.smtpUrl) return new SmtpMailer(mail.smtpUrl, mail.from);
  return new LogMailer(log);
}

export class LogMailer implements Mailer {
  readonly sent: Mail[] = [];
  constructor(private readonly log?: Logger) {}
  async send(mail: Mail) {
    this.sent.push(mail);
    // Bodies hold one-time links: never logged.
    this.log?.info("mail not sent (no RESEND_API_KEY, BREVO_API_KEY or SMTP_URL): would send", { to: mail.to, subject: mail.subject });
  }
}

const day = (d: Date) => d.toISOString().slice(0, 10);

function footer(cfg: Config): string {
  const lines = ["", "--", "OpenMargin Cloud"];
  if (cfg.polarPortalUrl) lines.push(`Billing and invoices: ${cfg.polarPortalUrl}`);
  if (cfg.mail.supportEmail) lines.push(`Help: ${cfg.mail.supportEmail}`);
  return lines.join("\n");
}

const exportSteps = (url: string) =>
  [
    "How to take your data with you:",
    `1. Reports as CSV: in ${url}, open Settings > API, create a token, then download (up to two years per file)`,
    `   ${url}/api/v1/daily.csv?from=YYYY-MM-DD&to=YYYY-MM-DD&token=<your token>`,
    "2. A full database copy (PostgreSQL dump): reply to this email and we send you a download link.",
    "3. Your Shopify and Meta data stays in Shopify and Meta; you can sync it again into any OpenMargin install.",
  ].join("\n");

export const templates = {
  welcome(cfg: Config, c: Customer, setupLink: string, viaApp: boolean): Mail {
    const how = viaApp
      ? `Create your owner account here (the link works once and expires on ${day(c.setupExpiresAt ?? new Date())}):\n${setupLink}`
      : [
          "Your first sign-in creates your owner account. Open this one-time link when you are ready to save the password it shows:",
          setupLink,
          `The link works once and expires on ${day(c.setupExpiresAt ?? new Date())}. If it has expired, reply and we send a new one.`,
          `Then go to ${c.url ?? "your instance"}/login and sign in with your email address (for example ${c.email}) and that password.`,
          "On this first sign-in the email you enter becomes the owner account: use the address you want to sign in with from now on. The password becomes the owner's password; change it under Your account.",
          "Later you can invite teammates (admins and read-only analysts) under Team & audit log; each signs in with their own email.",
        ].join("\n");
    return {
      to: c.email,
      subject: "Your OpenMargin Cloud is ready",
      text: [
        `Hi${c.name ? ` ${c.name}` : ""},`,
        "",
        "your private OpenMargin instance is running:",
        c.url ?? "",
        "",
        how,
        "",
        "It has its own server and its own database in the EU; nobody else's data is on it.",
        "Next: connect your Shopify store and (optionally) Meta Ads on the welcome page.",
        footer(cfg),
      ].join("\n"),
    };
  },

  cancelScheduled(cfg: Config, c: Customer): Mail {
    const end = c.currentPeriodEnd ? day(c.currentPeriodEnd) : "the end of your billing period";
    return {
      to: c.email,
      subject: "Your OpenMargin Cloud subscription is canceled",
      text: [
        "We are sorry to see you go.",
        "",
        `Your instance ${c.url ?? ""} keeps running until ${end}. After that it stays online for ${cfg.graceDays} more days so you can export your data, and then the server and its database are deleted for good.`,
        "Changed your mind? Resume the subscription in the billing portal before then and nothing is lost.",
        "",
        exportSteps(c.url ?? "your instance"),
        footer(cfg),
      ].join("\n"),
    };
  },

  deletionScheduled(cfg: Config, c: Customer): Mail {
    return {
      to: c.email,
      subject: `Your OpenMargin Cloud data will be deleted on ${day(c.deleteAfter ?? new Date())}`,
      text: [
        "Your OpenMargin Cloud subscription has ended.",
        "",
        `Your instance ${c.url ?? ""} stays online until ${day(c.deleteAfter ?? new Date())} so you can export your data. Then the server, its database and its volume are deleted permanently. Backups are not kept beyond that.`,
        "",
        exportSteps(c.url ?? "your instance"),
        "",
        "To keep it, subscribe again with the same email before that date and we reattach this instance.",
        footer(cfg),
      ].join("\n"),
    };
  },

  deleted(cfg: Config, c: Customer): Mail {
    return {
      to: c.email,
      subject: "Your OpenMargin Cloud instance has been deleted",
      text: [
        `As announced, your instance ${c.url ?? ""} and its database were deleted on ${day(new Date())}.`,
        "We keep your email address and billing history only as long as the law requires.",
        footer(cfg),
      ].join("\n"),
    };
  },

  ownerAlert(cfg: Config, c: Customer, what: string): Mail | null {
    if (!cfg.mail.ownerEmail) return null;
    return {
      to: cfg.mail.ownerEmail,
      subject: `[cloud control] ${what}: ${c.slug}`,
      text: [
        `Customer: ${c.email} (${c.plan})`,
        `Status: ${c.status}`,
        `Error: ${c.lastError ?? "-"}`,
        ...(/deploymentTriggerCreate|serviceConnect/.test(c.lastError ?? "")
          ? [
              "Fix: the Railway token may not attach the GitHub repo to a new service. Either connect the repo once on",
              `service ${c.slug} in the Railway dashboard (Settings > Source > Connect repo, branch main), after which this job`,
              "finishes by itself, or set RAILWAY_API_TOKEN (an account token) on cloud control so every new customer works.",
            ]
          : []),
        `Admin: ${cfg.publicUrl}/admin`,
      ].join("\n"),
    };
  },
};
