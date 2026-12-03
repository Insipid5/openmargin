/**
 * The Shopify custom pixel, generated per store. Pasted into Shopify admin › Settings ›
 * Customer events › Add custom pixel. Custom pixels run in Shopify's sandbox, under the
 * Customer Privacy API: Shopify only starts the pixel when the visitor's permissions cover the ones
 * it is set to require, and the script also follows `api.customerPrivacy` updates on the page.
 *
 * The script stops only on an explicit `false`. Shopify's own rule is that regions without a consent
 * requirement allow every purpose by default, and a pixel set to "Required" is not started at all
 * where consent is required and missing. Requiring `=== true` (round 3) dropped every event when a
 * value was absent, which is what a live test from a no-banner region showed: 0 events.
 */
export const CONSENT_RULE =
  "!c || (c.analyticsProcessingAllowed !== false && c.marketingAllowed !== false)";

/** The same consent rule as the pixel's, for tests and the setup page. */
export function consentAllows(c: { analyticsProcessingAllowed?: boolean | null; marketingAllowed?: boolean | null } | null | undefined): boolean {
  return !c || (c.analyticsProcessingAllowed !== false && c.marketingAllowed !== false);
}
export function pixelSnippet(opts: { endpoint: string; key: string; storeName: string }): string {
  const url = `${opts.endpoint.replace(/\/+$/, "")}/api/pixel?k=${opts.key}`;
  const name = opts.storeName.replace(/[\r\n*/]/g, " ").slice(0, 60);
  return `// OpenMargin pixel for ${name}
// Shopify admin > Settings > Customer events > Add custom pixel. Paste this, then Save and Connect.
// Customer privacy: Permission "Required", with Analytics and Marketing ticked; Data sale: "Data
// collected does not qualify as data sale". Shopify then starts it only where those purposes are
// allowed: everywhere without a consent requirement, and after "Accept" in cookie-banner regions.
// Sends page views, product views, add to cart, checkout started and completed with the page,
// UTM tags and referrer to your OpenMargin. No name, email, phone or address is sent.
const OM_URL = ${JSON.stringify(url)};
const OM_KEY = "om_vid";

let omConsent = init && init.customerPrivacy ? init.customerPrivacy : null;
const omPrivacy = typeof api !== "undefined" && api && api.customerPrivacy ? api.customerPrivacy : null;
if (omPrivacy && omPrivacy.subscribe) {
  omPrivacy.subscribe("visitorConsentCollected", (e) => {
    omConsent = e && e.customerPrivacy ? e.customerPrivacy : omConsent;
  });
}
// Shopify only starts this pixel with the permissions above. This check stops it at once when a
// visitor declines or withdraws consent on the page; a missing value is not a "no".
const omAllowed = () => ((c) => ${CONSENT_RULE})(omConsent);

let omVid = null;
async function omVisitor() {
  if (omVid) return omVid;
  try {
    omVid = await browser.localStorage.getItem(OM_KEY);
  } catch (e) {}
  if (!omVid || !/^[A-Za-z0-9_-]{8,64}$/.test(omVid)) {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    omVid = Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
    try {
      await browser.localStorage.setItem(OM_KEY, omVid);
    } catch (e) {}
  }
  return omVid;
}

async function omSend(event, extra) {
  if (!omAllowed()) return;
  const doc = (event.context && event.context.document) || {};
  const body = Object.assign(
    {
      v: 1,
      id: String(event.id),
      n: event.name,
      t: event.timestamp,
      vid: await omVisitor(),
      cid: event.clientId || null,
      u: (doc.location && doc.location.href) || "",
      r: doc.referrer || null,
    },
    extra || {},
  );
  try {
    await fetch(OM_URL, { method: "POST", body: JSON.stringify(body), keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } });
  } catch (e) {}
}

const omMoney = (m) => (m && typeof m.amount === "number" ? { val: m.amount, cur: m.currencyCode || null } : {});

analytics.subscribe("page_viewed", (event) => omSend(event));
analytics.subscribe("product_viewed", (event) => {
  const v = event.data && event.data.productVariant;
  omSend(event, v ? omMoney(v.price) : {});
});
analytics.subscribe("product_added_to_cart", (event) => {
  const l = event.data && event.data.cartLine;
  omSend(event, l ? omMoney(l.cost && l.cost.totalAmount) : {});
});
analytics.subscribe("checkout_started", (event) => {
  const c = (event.data && event.data.checkout) || {};
  omSend(event, Object.assign({ ct: c.token || null }, omMoney(c.totalPrice)));
});
analytics.subscribe("checkout_completed", (event) => {
  const c = (event.data && event.data.checkout) || {};
  omSend(event, Object.assign({ ct: c.token || null, o: c.order && c.order.id ? String(c.order.id) : null }, omMoney(c.totalPrice)));
});
`;
}
