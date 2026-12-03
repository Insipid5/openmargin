import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Standard Webhooks signature check (https://www.standardwebhooks.com), as Polar sends it:
 *   webhook-signature: v1,<base64 HMAC-SHA256 of "{webhook-id}.{webhook-timestamp}.{raw body}">
 *
 * Polar has two key schemes for the `whsec_…` secret (polar.sh/docs/integrate/webhooks/delivery):
 * - endpoints created on or after 2026-09-08: the standard one, key = base64-decode(secret without "whsec_");
 * - older endpoints: key = the UTF-8 bytes of the full "whsec_…" string.
 * Both keys are tried, like Polar's own SDKs do.
 */

export const TOLERANCE_SECONDS = 5 * 60;

export class WebhookVerificationError extends Error {}

export interface WebhookHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

export function signingKeys(secret: string): Buffer[] {
  const keys: Buffer[] = [];
  if (secret.startsWith("whsec_")) {
    const decoded = Buffer.from(secret.slice("whsec_".length), "base64");
    if (decoded.length > 0) keys.push(decoded);
  }
  keys.push(Buffer.from(secret, "utf8"));
  return keys;
}

export function sign(key: Buffer, id: string, timestamp: string, body: string | Buffer): string {
  const mac = createHmac("sha256", key);
  mac.update(`${id}.${timestamp}.`);
  mac.update(body);
  return mac.digest("base64");
}

export function verifyWebhook(secret: string, headers: Partial<WebhookHeaders>, body: Buffer, nowSeconds = Math.floor(Date.now() / 1000)): WebhookHeaders {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) throw new WebhookVerificationError("missing webhook headers");
  if (!/^\d{1,12}$/.test(timestamp)) throw new WebhookVerificationError("bad timestamp");
  const ts = Number(timestamp);
  if (Math.abs(nowSeconds - ts) > TOLERANCE_SECONDS) throw new WebhookVerificationError("timestamp outside tolerance");

  const offered = signature
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,"))
    .map((part) => Buffer.from(part.slice(3), "base64"));
  if (offered.length === 0) throw new WebhookVerificationError("no v1 signature");

  for (const key of signingKeys(secret)) {
    const expected = Buffer.from(sign(key, id, timestamp, body), "base64");
    for (const candidate of offered) {
      if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) return { id, timestamp, signature };
    }
  }
  throw new WebhookVerificationError("signature mismatch");
}
