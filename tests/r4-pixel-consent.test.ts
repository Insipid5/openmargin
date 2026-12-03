import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { consentAllows, pixelSnippet } from "@/lib/pixel/snippet";
import { payloadShopOrigin } from "@/lib/pixel/ingest";

type Privacy = { analyticsProcessingAllowed?: boolean; marketingAllowed?: boolean; preferencesProcessingAllowed?: boolean; saleOfDataAllowed?: boolean } | null | undefined;

/** Runs the generated pixel in a fake Shopify custom-pixel sandbox and returns what it sent. */
async function runPixel(initPrivacy: Privacy, opts: { withApi?: boolean; consentLater?: Privacy } = {}) {
  const handlers = new Map<string, (e: unknown) => unknown>();
  let consentListener: ((e: unknown) => void) | null = null;
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const store = new Map<string, string>();
  const sandbox = {
    init: initPrivacy === undefined ? {} : { customerPrivacy: initPrivacy },
    api: opts.withApi === false ? undefined : { customerPrivacy: { subscribe: (_name: string, cb: (e: unknown) => void) => (consentListener = cb) } },
    analytics: { subscribe: (name: string, cb: (e: unknown) => unknown) => handlers.set(name, cb) },
    browser: { localStorage: { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => void store.set(k, v) } },
    crypto: globalThis.crypto,
    Uint8Array,
    fetch: async (url: string, init: { body: string }) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return { status: 204 };
    },
  };
  const code = pixelSnippet({ endpoint: "https://om.example", key: `omp_${"A".repeat(32)}`, storeName: "Coffee" });
  runInNewContext(code, sandbox);
  const view = (id: string) =>
    handlers.get("page_viewed")!({ id, name: "page_viewed", timestamp: "2026-12-03T12:00:00Z", clientId: "c1", context: { document: { location: { href: "https://coffee.example/?utm_source=facebook" }, referrer: "" } } });
  await view("e1");
  if (opts.consentLater !== undefined) {
    (consentListener as ((e: unknown) => void) | null)?.({ customerPrivacy: opts.consentLater });
    await view("e2");
  }
  return sent;
}

const ALL = { analyticsProcessingAllowed: true, marketingAllowed: true, preferencesProcessingAllowed: true, saleOfDataAllowed: true };

describe("pixel consent (Shopify Customer Privacy API)", () => {
  it("sends where Shopify allows analytics and marketing (no-banner regions default to allowed)", async () => {
    const sent = await runPixel(ALL);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`https://om.example/api/pixel?k=omp_${"A".repeat(32)}`);
    expect(sent[0]!.body).toMatchObject({ v: 1, id: "e1", n: "page_viewed", u: "https://coffee.example/?utm_source=facebook" });
  });

  it("a missing privacy object or missing values are not a 'no' (the round-3 script dropped these)", async () => {
    expect(await runPixel(undefined)).toHaveLength(1);
    expect(await runPixel(null)).toHaveLength(1);
    expect(await runPixel({})).toHaveLength(1);
    expect(await runPixel({ analyticsProcessingAllowed: true })).toHaveLength(1);
    expect(await runPixel(ALL, { withApi: false })).toHaveLength(1);
  });

  it("an explicit refusal of analytics or marketing stops it", async () => {
    expect(await runPixel({ ...ALL, analyticsProcessingAllowed: false })).toHaveLength(0);
    expect(await runPixel({ ...ALL, marketingAllowed: false })).toHaveLength(0);
    // Preferences and sale of data are not what the pixel needs.
    expect(await runPixel({ ...ALL, preferencesProcessingAllowed: false, saleOfDataAllowed: false })).toHaveLength(1);
  });

  it("follows visitorConsentCollected: Decline on the banner stops it, Accept starts it", async () => {
    const declined = await runPixel(ALL, { consentLater: { ...ALL, marketingAllowed: false, analyticsProcessingAllowed: false } });
    expect(declined.map((s) => s.body.id)).toEqual(["e1"]);
    const accepted = await runPixel({ ...ALL, analyticsProcessingAllowed: false, marketingAllowed: false }, { consentLater: ALL });
    expect(accepted.map((s) => s.body.id)).toEqual(["e2"]);
  });

  it("the TypeScript rule is the one in the script", () => {
    expect(consentAllows(null)).toBe(true);
    expect(consentAllows({})).toBe(true);
    expect(consentAllows({ analyticsProcessingAllowed: false, marketingAllowed: true })).toBe(false);
    expect(consentAllows({ analyticsProcessingAllowed: true, marketingAllowed: false })).toBe(false);
  });
});

describe("pixel ingest: a sandboxed request with no Referer", () => {
  it("is matched on the page address in the event", () => {
    expect(payloadShopOrigin(JSON.stringify({ u: "https://Coffee.example/products/x?a=1" }))).toBe("https://coffee.example");
    expect(payloadShopOrigin(JSON.stringify({ u: 42 }))).toBeNull();
    expect(payloadShopOrigin("{broken")).toBeNull();
  });
});
