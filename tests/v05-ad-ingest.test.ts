import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { withCampaigns } from "@/lib/ad-spend";
import { adIngestLimits, handleAdIngestRequest, hashAdIngestKey, type AdIngestLimits, type AdIngestRequest } from "@/lib/ads-ingest/ingest";
import { MAX_INGEST_BODY, readIngestPayload } from "@/lib/ads-ingest/payload";
import { generateGoogleAdsScript, ingestUrl } from "@/lib/ads-ingest/script";

const KEY = `omi_${"K".repeat(32)}`;
const OTHER = `omi_${"Q".repeat(32)}`;
const NOW = new Date("2026-12-04T06:00:00Z");
const fail = async () => new Response("offline", { status: 503 });

const row = (over: Record<string, unknown> = {}) => ({
  date: "2026-12-03",
  campaignId: "111",
  campaign: "Search - Brand",
  cost: 40,
  clicks: 60,
  impressions: 1800,
  conversions: 2,
  value: 180,
  ...over,
});
const body = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  v: 1,
  source: "google_ads_script",
  account: "123-456-7890",
  currency: "USD",
  rows,
  ...over,
});

let db: Db;
let limits: AdIngestLimits;

function req(over: Partial<AdIngestRequest> & { json?: unknown; raw?: string } = {}): AdIngestRequest {
  const text = over.raw ?? JSON.stringify(over.json ?? body([row()]));
  return {
    method: "POST",
    key: KEY,
    address: "198.51.100.4",
    contentType: "application/json",
    contentLength: Buffer.byteLength(text),
    readBody: async (max) => (Buffer.byteLength(text) > max ? null : text),
    ...over,
  };
}
const send = (r: AdIngestRequest, opts: { demo?: boolean } = {}) => handleAdIngestRequest(db, r, limits, { now: NOW, fetch: fail, ...opts });
const google = async () =>
  (
    await db
      .select()
      .from(schema.manualAdSpend)
      .where(and(eq(schema.manualAdSpend.storeId, 1), eq(schema.manualAdSpend.channel, "google")))
  )
    .map((r) => `${r.date}=${r.spend}`)
    .sort();
const campaigns = async () =>
  (await db.select().from(schema.adCampaignSpend).where(eq(schema.adCampaignSpend.storeId, 1))).map((r) => `${r.date}/${r.campaignId}=${r.spend}`).sort();

beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(schema.stores).values({ id: 2, name: "Tea" }).onConflictDoNothing();
  await db.insert(schema.settings).values([
    { id: 1, currency: "USD" },
    { id: 2, currency: "EUR" },
  ]);
  await db.insert(schema.adIngest).values([
    { storeId: 1, keyHash: hashAdIngestKey(KEY), encryptedKey: "x" },
    { storeId: 2, keyHash: hashAdIngestKey(OTHER), encryptedKey: "x" },
  ]);
});
beforeEach(() => {
  limits = adIngestLimits(30, 12, () => NOW.getTime());
});

describe("ingest validation", () => {
  it("accepts the script's payload and rejects bad shapes, future and ancient days", () => {
    expect(readIngestPayload(body([row()]), "2026-12-04").ok).toBe(true);
    expect(readIngestPayload(body([row({ cost: -1 })]), "2026-12-04")).toMatchObject({ ok: false });
    expect(readIngestPayload(body([row({ date: "03/12/2026" })]), "2026-12-04")).toMatchObject({ ok: false });
    expect(readIngestPayload(body([row()], { currency: "usd" }), "2026-12-04")).toMatchObject({ ok: false });
    expect(readIngestPayload(body([row()], { source: "other" }), "2026-12-04")).toMatchObject({ ok: false });
    expect(readIngestPayload(body([row({ date: "2026-12-07" })]), "2026-12-04")).toMatchObject({ ok: false, error: expect.stringContaining("future") });
    expect(readIngestPayload(body([row({ date: "2024-01-01" })]), "2026-12-04")).toMatchObject({ ok: false, error: expect.stringContaining("days ago") });
    expect(readIngestPayload(body(Array.from({ length: 5001 }, () => row())), "2026-12-04")).toMatchObject({ ok: false });
  });
});

describe("POST /api/ingest/ads", () => {
  it("refuses a wrong key, a missing key, GET, non-JSON and an oversized body", async () => {
    expect((await send(req({ key: `omi_${"Z".repeat(32)}` }))).status).toBe(401);
    expect((await send(req({ key: null }))).status).toBe(401);
    expect((await send(req({ key: "omp_pixelkey" }))).status).toBe(401);
    expect((await send(req({ method: "GET" }))).status).toBe(405);
    expect((await send(req({ contentType: "text/plain" }))).status).toBe(415);
    expect((await send(req({ raw: "{nope" }))).status).toBe(400);
    const big = "x".repeat(MAX_INGEST_BODY + 1);
    expect((await send(req({ raw: big, contentLength: null }))).status).toBe(413);
    expect((await send(req({ raw: big }))).status).toBe(413);
    const [cfg] = await db.select().from(schema.adIngest).where(eq(schema.adIngest.storeId, 1));
    expect(cfg!.lastError).toContain("Not JSON");
  });

  it("the read-only demo refuses writes", async () => {
    expect((await send(req(), { demo: true })).status).toBe(403);
  });

  it("stores campaign days, sums them into the day total, and re-sent days replace instead of adding", async () => {
    const res = await send(
      req({ json: body([row(), row({ campaignId: "112", campaign: "Search - Generic", cost: 25.5 }), row({ date: "2026-12-02", cost: 30 })]) }),
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true, days: 2, campaigns: 3 });
    expect(await google()).toEqual(["2026-12-02=30", "2026-12-03=65.5"]);
    // The same push again: nothing changes.
    expect(
      (await send(req({ json: body([row(), row({ campaignId: "112", campaign: "Search - Generic", cost: 25.5 }), row({ date: "2026-12-02", cost: 30 })]) })))
        .status,
    ).toBe(200);
    expect(await google()).toEqual(["2026-12-02=30", "2026-12-03=65.5"]);
    // Later, 3 Dec has more spend and the generic campaign is gone: the day is replaced as a whole.
    expect((await send(req({ json: body([row({ cost: 50 })]) }))).status).toBe(200);
    expect(await google()).toEqual(["2026-12-02=30", "2026-12-03=50"]);
    expect(await campaigns()).toEqual(["2026-12-02/111=30", "2026-12-03/111=50"]);
    const [cfg] = await db.select().from(schema.adIngest).where(eq(schema.adIngest.storeId, 1));
    expect(cfg).toMatchObject({ lastPushRows: 1, lastPushAccount: "123-456-7890", lastError: null });
    expect(cfg!.lastPushAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("a key writes only its own store, converted into that store's currency", async () => {
    await db.insert(schema.fxDaily).values([
      { day: "2026-12-03", currency: "USD", perEur: 1.25, source: "manual" },
      { day: "2026-12-03", currency: "EUR", perEur: 1, source: "manual" },
    ]);
    expect((await send(req({ key: OTHER, json: body([row({ cost: 100, value: 250 })]) }))).status).toBe(200);
    const [tea] = await db.select().from(schema.manualAdSpend).where(eq(schema.manualAdSpend.storeId, 2));
    expect(tea).toMatchObject({ channel: "google", spend: 80, conversionValue: 200, currency: "USD", originalSpend: 100 });
    // A currency without any rate is refused with the reason, nothing stored.
    const res = await send(req({ key: OTHER, json: body([row({ date: "2026-12-01" })], { currency: "RSD" }) }));
    expect(res.status).toBe(422);
    expect(JSON.parse(res.body).error).toContain("No exchange rate");
  });

  it("rate-limits per address and per store", async () => {
    const small = adIngestLimits(2, 100, () => NOW.getTime());
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await handleAdIngestRequest(db, req(), small, { now: NOW, fetch: fail })).status);
    expect(statuses).toEqual([200, 200, 429]);
    const perStore = adIngestLimits(100, 1, () => NOW.getTime());
    expect((await handleAdIngestRequest(db, req(), perStore, { now: NOW, fetch: fail })).status).toBe(200);
    expect((await handleAdIngestRequest(db, req({ address: "203.0.113.9" }), perStore, { now: NOW, fetch: fail })).status).toBe(429);
  });
});

describe("campaign rows on the Ads page", () => {
  it("splits a day into campaigns only while they add up to the stored total", () => {
    const manual = [
      { date: "2026-12-03", channel: "google" as const, spend: 65.5, conversions: 3, conversionValue: 241 },
      { date: "2026-12-02", channel: "google" as const, spend: 99, conversions: null, conversionValue: null },
    ];
    const camp = (date: string, id: string, spend: number) => ({
      date,
      channel: "google" as const,
      campaignId: id,
      campaignName: id,
      spend,
      impressions: 0,
      clicks: 1,
      conversions: 0,
      conversionValue: 0,
    });
    const facts = withCampaigns(manual, [camp("2026-12-03", "a", 40), camp("2026-12-03", "b", 25.5), camp("2026-12-02", "a", 30)]);
    expect(facts.map((f) => `${f.day}/${f.campaignId}=${f.spend}`)).toEqual([
      "2026-12-03/google:a=40",
      "2026-12-03/google:b=25.5",
      "2026-12-02/manual:google=99",
    ]);
    expect(facts.reduce((n, f) => n + f.spend, 0)).toBeCloseTo(164.5, 6);
  });
});

/** Runs the generated script against stand-ins for Google's AdsApp, UrlFetchApp, Utilities and Logger. */
function runScript(code: string, reportRows: Record<string, string | number>[], answer = 200) {
  const posts: { url: string; options: { method: string; contentType: string; payload: string; muteHttpExceptions: boolean } }[] = [];
  const logs: string[] = [];
  let query = "";
  const AdsApp = {
    currentAccount: () => ({ getTimeZone: () => "Europe/Berlin", getCustomerId: () => "123-456-7890", getCurrencyCode: () => "EUR" }),
    report: (q: string) => {
      query = q;
      let i = 0;
      return { rows: () => ({ hasNext: () => i < reportRows.length, next: () => reportRows[i++] }) };
    },
  };
  const UrlFetchApp = {
    fetch: (url: string, options: (typeof posts)[number]["options"]) => {
      posts.push({ url, options });
      return { getResponseCode: () => answer, getContentText: () => (answer === 200 ? '{"ok":true}' : '{"error":"Unknown ingest key."}') };
    },
  };
  const Utilities = { formatDate: (d: Date) => d.toISOString().slice(0, 10) };
  const Logger = { log: (s: string) => logs.push(s) };
  const fn = new Function("AdsApp", "UrlFetchApp", "Utilities", "Logger", `${code}\nmain();`);
  let error: unknown = null;
  try {
    fn(AdsApp, UrlFetchApp, Utilities, Logger);
  } catch (err) {
    error = err;
  }
  return { posts, logs, query, error };
}

describe("Google Ads Script generator", () => {
  const opts = { endpoint: "https://profit.example.com/api/ingest/ads", key: KEY, storeName: 'Coffee */ "Gear"', generatedOn: "2026-12-04" };

  it("embeds this install's ingest address and is valid JavaScript", () => {
    const code = generateGoogleAdsScript(opts);
    expect(code).toContain(JSON.stringify(ingestUrl(opts.endpoint, KEY)));
    expect(code).toContain("UrlFetchApp.fetch");
    expect(code).toContain("muteHttpExceptions: true");
    expect(() => new Function(code)).not.toThrow();
    // A store name cannot close the header comment.
    expect(code.match(/\*\//g)).toHaveLength(1);
    expect(() => generateGoogleAdsScript({ ...opts, key: "nope" })).toThrow();
    expect(() => generateGoogleAdsScript({ ...opts, endpoint: "javascript:alert(1)" })).toThrow();
  });

  it("reads the campaign report and posts a payload the endpoint accepts", () => {
    const rows = [
      {
        "segments.date": "2026-12-03",
        "campaign.id": 111,
        "campaign.name": "Search - Brand",
        "metrics.cost_micros": "40120000",
        "metrics.clicks": "60",
        "metrics.impressions": "1,800",
        "metrics.conversions": "2.5",
        "metrics.conversions_value": "180.4",
      },
      {
        "segments.date": "2026-12-02",
        "campaign.id": 111,
        "campaign.name": "Search - Brand",
        "metrics.cost_micros": 30000000,
        "metrics.clicks": 50,
        "metrics.impressions": 1500,
        "metrics.conversions": 1,
        "metrics.conversions_value": 70,
      },
    ];
    const run = runScript(generateGoogleAdsScript(opts), rows);
    expect(run.error).toBeNull();
    expect(run.query).toContain("FROM campaign");
    expect(run.query).toMatch(/segments\.date BETWEEN '\d{4}-\d{2}-\d{2}' AND '\d{4}-\d{2}-\d{2}'/);
    expect(run.posts).toHaveLength(1);
    expect(run.posts[0]!.options).toMatchObject({ method: "post", contentType: "application/json", muteHttpExceptions: true });
    const payload = JSON.parse(run.posts[0]!.options.payload);
    expect(payload).toMatchObject({ v: 1, source: "google_ads_script", account: "123-456-7890", currency: "EUR" });
    expect(payload.rows[0]).toEqual({
      date: "2026-12-02",
      campaignId: "111",
      campaign: "Search - Brand",
      cost: 30,
      clicks: 50,
      impressions: 1500,
      conversions: 1,
      value: 70,
    });
    expect(payload.rows[1]).toMatchObject({ date: "2026-12-03", cost: 40.12, impressions: 1800, conversions: 2.5 });
    expect(readIngestPayload(payload, "2026-12-04").ok).toBe(true);
    expect(run.logs.at(-1)).toContain("Sent 2 campaign days");
  });

  it("splits big accounts into requests of whole days and stops loudly when refused", () => {
    const many = [];
    for (let d = 1; d <= 3; d++)
      for (let c = 0; c < 900; c++)
        many.push({
          "segments.date": `2026-12-0${d}`,
          "campaign.id": c,
          "campaign.name": `C${c}`,
          "metrics.cost_micros": 1000000,
          "metrics.clicks": 1,
          "metrics.impressions": 1,
          "metrics.conversions": 0,
          "metrics.conversions_value": 0,
        });
    const run = runScript(generateGoogleAdsScript(opts), many);
    expect(run.posts.map((p) => new Set(JSON.parse(p.options.payload).rows.map((r: { date: string }) => r.date)).size)).toEqual([2, 1]);
    expect(run.posts.every((p) => JSON.parse(p.options.payload).rows.length <= 2000)).toBe(true);
    const refused = runScript(generateGoogleAdsScript(opts), many.slice(0, 1), 401);
    expect(String(refused.error)).toContain("OpenMargin refused the push (401)");
  });
});
