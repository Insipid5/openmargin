import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

export const hmac = (key: string | Buffer, data: string): string => createHmac("sha256", key).update(data).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * CRON_SECRET for one instance, derived from CONTROL_SECRET so cloud control can call the
 * instance's /api/cron/sync without storing a secret per customer.
 */
export const instanceCronSecret = (controlSecret: string, customerId: string): string => hmac(controlSecret, `cron:${customerId}`);

/** Random string from an alphabet without modulo bias. */
export function randomString(length: number, alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"): string {
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < 256 - (256 % alphabet.length)) out += alphabet[b % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}
