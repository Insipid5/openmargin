import "server-only";
import { and, count, eq } from "drizzle-orm";
import { brand } from "@/config/brand";
import type { Db } from "@/db";
import { notificationChannels, notificationLog, settings, stores } from "@/db/schema";
import { decryptSecret } from "@/lib/secrets";
import { env } from "@/lib/env";
import { safeFetch } from "@/lib/outbound";
import { runTrusted } from "@/lib/request-context";
import { digestDue } from "./format";
import { sendToChannel, type ChannelConfig, type Mailer, type SendDeps } from "./channels";
import { buildDailyReport } from "./report";
import { brevoMailer, mailProblem, mailTransport, resendMailer } from "./http-mail";

let mailer: Mailer | null | undefined;

const mailSettings = () => ({ resendApiKey: env.resendApiKey, brevoApiKey: env.brevoApiKey, smtpUrl: env.smtpUrl, from: env.smtpFrom });

/** Whether email can be sent (an API key with a sender, or SMTP_URL). */
export const emailReady = () => mailProblem(mailSettings()) === null;

/**
 * The email transport: Resend (RESEND_API_KEY) or Brevo (BREVO_API_KEY) over HTTPS, else SMTP
 * from SMTP_URL; null when email is not set up.
 */
export async function getMailer(): Promise<Mailer | null> {
  if (mailer !== undefined) return mailer;
  const s = mailSettings();
  if (mailProblem(s)) return (mailer = null);
  const how = mailTransport(s);
  if (how === "resend") return (mailer = resendMailer(env.resendApiKey!));
  if (how === "brevo") return (mailer = brevoMailer(env.brevoApiKey!));
  const nodemailer = await import("nodemailer");
  return (mailer = nodemailer.createTransport(env.smtpUrl!) as unknown as Mailer);
}

async function sendDeps(): Promise<SendDeps> {
  return { fetch: safeFetch(), mailer: await getMailer(), mailProblem: mailProblem(mailSettings()) ?? undefined, from: env.smtpFrom ?? `${brand.name} <no-reply@localhost>` };
}

type ChannelRow = typeof notificationChannels.$inferSelect;

async function deliver(db: Db, channel: ChannelRow, subject: string, text: string, log: { kind: "digest" | "alert" | "test"; day: string; alertKind?: string }) {
  const storeId = channel.storeId;
  try {
    const config = JSON.parse(decryptSecret(channel.encryptedConfig)) as ChannelConfig;
    await sendToChannel(config, subject, text, await sendDeps());
    await db.update(notificationChannels).set({ lastSentAt: new Date(), lastError: null }).where(eq(notificationChannels.id, channel.id));
    await db.insert(notificationLog).values({ ...log, storeId, channelId: channel.id, status: "sent", message: subject });
    return { channelId: channel.id, ok: true as const };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.update(notificationChannels).set({ lastError: message }).where(eq(notificationChannels.id, channel.id));
    await db.insert(notificationLog).values({ ...log, storeId, channelId: channel.id, status: "error", message });
    return { channelId: channel.id, ok: false as const, error: message };
  }
}

/** Sends yesterday's digest of the current store to one of its channels now. Callers must check admin rights (and refuse in demo mode). */
export async function sendTestMessage(db: Db, storeId: number, channelId: number) {
  const [channel] = await db
    .select()
    .from(notificationChannels)
    .where(and(eq(notificationChannels.storeId, storeId), eq(notificationChannels.id, channelId)));
  if (!channel) throw new Error("That channel no longer exists.");
  const report = await buildDailyReport();
  return deliver(db, channel, `Test: ${brand.name} daily receipt for ${report.day}`, report.text, { kind: "test", day: report.day });
}

export interface ScheduledResult {
  status: "sent" | "failed" | "skipped";
  reason?: string;
  day?: string;
  results?: { channelId: number; ok: boolean; error?: string }[];
}

/**
 * Called by the cron route after every sync, once per store. Once a day, at or after the
 * digest hour (store timezone), sends yesterday's digest, or only the alerts when the digest is off.
 */
export async function runScheduledNotifications(db: Db, storeId: number, now = new Date()): Promise<ScheduledResult> {
  if (env.demo) return { status: "skipped", reason: "Demo mode never sends." };
  return runTrusted({ via: "cron", storeIds: "all", storeId }, async () => {
    const [s] = await db.select().from(settings).where(eq(settings.id, storeId));
    if (!s) return { status: "skipped", reason: "No settings yet." };
    const due = digestDue(now, s.timezone, s.digestHour, s.lastDigestDay);
    if (!due.due) return { status: "skipped", reason: due.reason, day: due.day };
    const report = await buildDailyReport(due.day);
    const channels = await db
      .select()
      .from(notificationChannels)
      .where(and(eq(notificationChannels.storeId, storeId), eq(notificationChannels.enabled, true)));
    await db.update(settings).set({ lastDigestDay: report.day }).where(eq(settings.id, storeId));
    if (!channels.length) return { status: "skipped", reason: "No channels.", day: report.day };
    if (!s.digestEnabled && report.alerts.length === 0) return { status: "skipped", reason: "Digest off and no alerts.", day: report.day };
    const [store] = await db.select({ name: stores.name }).from(stores).where(eq(stores.id, storeId));
    const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(stores);
    const who = n > 1 && store ? ` (${store.name})` : "";
    const subject = s.digestEnabled
      ? `${brand.name}${who}: ${report.day} net profit ${report.text.split("\n").find((l) => l.startsWith("Net profit"))?.replace(/^Net profit\s+/, "") ?? ""}`
      : `${brand.name}${who} alert: ${report.alerts[0]!.message}`;
    const text = s.digestEnabled ? report.text : ["Alerts for " + report.day, ...report.alerts.map((a) => `! ${a.message}`)].join("\n");
    const results = [];
    for (const channel of channels) {
      results.push(await deliver(db, channel, subject, text, { kind: s.digestEnabled ? "digest" : "alert", day: report.day, alertKind: s.digestEnabled ? undefined : report.alerts.map((a) => a.kind).join(",") }));
    }
    return { status: results.some((r) => r.ok) ? "sent" : "failed", day: report.day, results };
  });
}
