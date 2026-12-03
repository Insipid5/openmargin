import type { ShopifyCredentials } from "./client";
import { normalizeShopDomain } from "./parse";

/** The fields of a reconnect form: a blank field keeps the saved value. Secrets never leave the server. */
export function fillFromSaved(form: Record<string, unknown>, saved: { shop: string; credentials: ShopifyCredentials } | null): Record<string, unknown> {
  const blank = (k: string) => typeof form[k] !== "string" || !(form[k] as string).trim();
  if (!saved) return form;
  const out = { ...form };
  if (blank("shop")) out.shop = saved.shop;
  const sameShop = normalizeShopDomain(String(out.shop)) === saved.shop;
  if ("clientId" in saved.credentials && out.method === "client") {
    if (blank("clientId")) out.clientId = saved.credentials.clientId;
    // The saved secret is only reused for the same shop and the same app.
    if (blank("clientSecret") && sameShop && String(out.clientId).trim() === saved.credentials.clientId) out.clientSecret = saved.credentials.clientSecret;
  }
  if ("accessToken" in saved.credentials && out.method === "token" && blank("token") && sameShop) out.token = saved.credentials.accessToken;
  return out;
}
