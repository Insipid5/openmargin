import "server-only";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
export { MIN_PASSWORD_LENGTH, productionConfigErrors } from "./config-check";

const truthy = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

export const env = {
  demo: truthy(process.env.DEMO),
  databaseUrl: process.env.DATABASE_URL || undefined,
  dataDir: path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data"),
  adminPassword: process.env.ADMIN_PASSWORD || undefined,
  cronSecret: process.env.CRON_SECRET || undefined,
  /** SMTP server for the email digest, e.g. smtps://user:pass@smtp.example.com:465. */
  smtpUrl: process.env.SMTP_URL || undefined,
  /** Sender address for the email digest, e.g. "OpenMargin <profit@example.com>". MAIL_FROM works too. */
  smtpFrom: process.env.SMTP_FROM || process.env.MAIL_FROM || undefined,
  /** Resend HTTPS API key: email without SMTP (Railway Hobby blocks SMTP ports). */
  resendApiKey: process.env.RESEND_API_KEY || undefined,
  /** Brevo HTTPS API key: email without SMTP and without a domain (one verified sender address). */
  brevoApiKey: process.env.BREVO_API_KEY || undefined,
  /** Theme for browsers that have not picked one (till, halo, meter). Settings can override it. */
  defaultTheme: process.env.DEFAULT_THEME || undefined,
  production: process.env.NODE_ENV === "production",
  /**
   * Hosted (Cloud) mode: the person signing in is a customer, not the server's owner,
   * so nothing they type may reach the provider's private network (no local Ollama).
   */
  hosted: truthy(process.env.HOSTED),
  /** Delete orders, refunds and ad rows older than this many days after each scheduled sync. Unset: keep everything. */
  retentionDays: positiveInt(process.env.DATA_RETENTION_DAYS),
  /** Requests per minute one address may make to /api/v1 and /api/mcp. */
  apiRateLimit: positiveInt(process.env.API_RATE_LIMIT) ?? 300,
  /** Pixel events per minute one address may send to /api/pixel. */
  pixelAddressLimit: positiveInt(process.env.PIXEL_RATE_LIMIT) ?? 240,
  /** Pixel events per minute one store may receive in total. */
  pixelStoreLimit: positiveInt(process.env.PIXEL_STORE_RATE_LIMIT) ?? 1200,
  /** Pixel events per minute from one visitor id of one store. */
  pixelVisitorLimit: positiveInt(process.env.PIXEL_VISITOR_RATE_LIMIT) ?? 60,
  /** Pixel events stored per store per UTC day; past it events are refused and Data health warns. */
  pixelDailyCap: positiveInt(process.env.PIXEL_DAILY_CAP) ?? 200_000,
  /** Pixel events older than this many days are deleted after each scheduled sync (at least 180). */
  pixelRetentionDays: Math.max(180, positiveInt(process.env.PIXEL_RETENTION_DAYS) ?? 400),
  /** Requests per minute one address may send to /api/ingest/ads (the Google Ads Script). */
  adIngestAddressLimit: positiveInt(process.env.AD_INGEST_RATE_LIMIT) ?? 30,
  /** Pushes per minute one store may receive at /api/ingest/ads. */
  adIngestStoreLimit: positiveInt(process.env.AD_INGEST_STORE_RATE_LIMIT) ?? 12,
};

function positiveInt(v: string | undefined): number | undefined {
  const n = Number(v);
  return v && Number.isInteger(n) && n > 0 ? n : undefined;
}

/** Earlier APP_SECRET values (comma-separated), still accepted for decrypting while you rotate. */
export function previousSecrets(): string[] {
  return (process.env.APP_SECRET_PREVIOUS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

let cachedSecret: string | undefined;

/**
 * Secret used for token encryption and session signing.
 * Uses APP_SECRET when set. In development (only) it generates one and stores it
 * in the data directory so a fresh `npm run dev` works without any configuration.
 */
export function appSecret(): string {
  if (cachedSecret) return cachedSecret;
  if (process.env.APP_SECRET) return (cachedSecret = process.env.APP_SECRET);
  if (env.production && !env.demo) throw new Error("APP_SECRET is not set. Generate one with `openssl rand -base64 32` and restart.");
  const file = path.join(env.dataDir, ".app-secret");
  if (existsSync(file)) return (cachedSecret = readFileSync(file, "utf8").trim());
  mkdirSync(env.dataDir, { recursive: true });
  const generated = randomBytes(32).toString("base64url");
  writeFileSync(file, generated, { mode: 0o600 });
  console.warn(`[env] APP_SECRET is not set; generated one at ${file} for development.`);
  return (cachedSecret = generated);
}
