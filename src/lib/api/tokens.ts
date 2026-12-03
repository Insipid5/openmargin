import { createHash, randomBytes } from "node:crypto";

export const TOKEN_PREFIX = "om_";

/** A new read-only API token: "om_" + 32 random bytes, base64url. Shown once, stored as a SHA-256 hash. */
export function generateApiToken(): { token: string; hash: string; prefix: string } {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashApiToken(token), prefix: token.slice(0, 10) };
}

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function looksLikeApiToken(value: string | null | undefined): value is string {
  return typeof value === "string" && /^om_[A-Za-z0-9_-]{40,60}$/.test(value);
}

/** Token from `Authorization: Bearer …`, or from `?token=` where allowed (CSV links for spreadsheets). */
export function tokenFromRequest(headers: Headers, url: URL, allowQuery: boolean): string | null {
  const auth = headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  if (allowQuery) return url.searchParams.get("token");
  return null;
}
