import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { applyShopCurrency, syncMeta } from "@/lib/sync";
import type { MetaClient } from "@/lib/meta/client";
import type { ParsedInsight } from "@/lib/meta/parse";
import { convertAmount, convertRow, DailyRates, MissingRateError, parseEcbHistory } from "@/lib/metrics/fx-daily";
import { saveDailyRates } from "@/lib/fx-daily";

const rows = [
  { day: "2026-11-27", currency: "USD", perEur: 1.05, source: "ecb" as const },
  { day: "2026-11-27", currency: "GBP", perEur: 0.84, source: "ecb" as const },
  { day: "2026-11-30", currency: "USD", perEur: 1.1, source: "ecb" as const },
  { day: "2026-11-30", currency: "GBP", perEur: 0.88, source: "ecb" as const },
];

describe("daily exchange rates (pure)", () => {
  const rates = new DailyRates(rows);
  it("uses the spend day's rate, EUR to USD and USD to EUR", () => {
    expect(rates.conversion("2026-11-30", "EUR", "USD")).toMatchObject({ rate: 1.1, rateDate: "2026-11-30", approx: false });
    expect(rates.conversion("2026-11-30", "USD", "EUR")!.rate).toBeCloseTo(1 / 1.1, 12);
    expect(convertAmount(100, 1.1)).toBe(110);
  });
  it("crosses through EUR for two non-EUR currencies", () => {
    expect(rates.conversion("2026-11-30", "GBP", "USD")!.rate).toBeCloseTo(1.1 / 0.88, 12);
  });
  it("weekends use the last working day's rate", () => {
    expect(rates.conversion("2026-11-29", "EUR", "USD")).toMatchObject({ rate: 1.05, rateDate: "2026-11-27", approx: false });
  });
  it("before the first known rate: the earliest one, marked approximate after 7 days", () => {
    expect(rates.conversion("2026-11-25", "EUR", "USD")).toMatchObject({ rateDate: "2026-11-27", approx: false });
    expect(rates.conversion("2026-01-01", "EUR", "USD")).toMatchObject({ rateDate: "2026-11-27", approx: true });
  });
  it("a typed-in rate wins over the ECB on its day", () => {
    const r = new DailyRates([...rows, { day: "2026-11-30", currency: "USD", perEur: 1.2, source: "manual" }]);
    expect(r.conversion("2026-11-30", "EUR", "USD")).toMatchObject({ rate: 1.2, source: "manual" });
  });
  it("missing rate: falls back to typed-in instance rates, else null", () => {
    expect(rates.conversion("2026-11-30", "EUR", "RSD")).toBeNull();
    expect(rates.conversion("2026-11-30", "EUR", "RSD", { base: "RSD", rates: { EUR: 117.2 } })).toMatchObject({ rate: 117.2, source: "typed", approx: true });
    expect(() => convertRow({ date: "2026-11-30", spend: 10 }, { amount: "spend" }, "EUR", "RSD", rates)).toThrow(MissingRateError);
  });
  it("converted rows keep the original amounts, the rate and its date; same currency stays untouched", () => {
    const r = convertRow({ date: "2026-11-30", spend: 100, purchaseValue: 250 }, { amount: "spend", value: "purchaseValue" }, "EUR", "USD", rates);
    expect(r).toMatchObject({ spend: 110, purchaseValue: 275, currency: "EUR", originalSpend: 100, originalValue: 250, fxRate: 1.1, fxDate: "2026-11-30", fxSource: "ecb" });
    expect(convertRow({ date: "2026-11-30", spend: 100 }, { amount: "spend" }, "USD", "USD", rates)).toMatchObject({ spend: 100, currency: null, fxRate: null });
  });
  it("parses the ECB 90-day history feed", () => {
    const xml = `<Cube><Cube time='2026-12-02'><Cube currency='USD' rate='1.1612'/><Cube currency='GBP' rate='0.8798'/></Cube><Cube time="2026-12-01"><Cube currency="USD" rate="1.16"/></Cube></Cube>`;
    expect(parseEcbHistory(xml)).toEqual([
      { day: "2026-12-02", perEur: { USD: 1.1612, GBP: 0.8798 } },
      { day: "2026-12-01", perEur: { USD: 1.16 } },
    ]);
  });
});

describe("Meta spend in another currency (PGlite)", () => {
  let db: Db;
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: "./drizzle" });
    db = pg as unknown as Db;
    // No network in tests: pretend the ECB was fetched a moment ago.
    (globalThis as unknown as { __fxHistFetchedAt?: number }).__fxHistFetchedAt = Date.now();
    await saveDailyRates(db, [{ day: "2026-11-30", perEur: { USD: 1.1 } }]);
    await db.insert(schema.settings).values({ id: 1, currency: "USD", timezone: "UTC" }).onConflictDoUpdate({ target: schema.settings.id, set: { currency: "USD" } });
  });

  const insight = (spend: number): ParsedInsight =>
    ({ date: "2026-11-30", adId: "a1", adName: "Ad", adsetId: "s1", adsetName: "Set", campaignId: "c1", campaignName: "Camp", spend, impressions: 10, clicks: 1, purchases: 1, purchaseValue: 40 }) as ParsedInsight;
  const client = (page: ParsedInsight[]) => ({ async *insights() { yield page; } }) as unknown as MetaClient;
  const conn = (currency: string) => ({ storeId: 1, provider: "meta", account: "act_1", encryptedToken: "", cursor: "2026-11-30", lastSyncedAt: null, createdAt: new Date(), currency, timezone: null, warning: null }) as const;

  it("converts EUR spend into the USD store at the day's rate and keeps the original", async () => {
    await syncMeta(db, conn("EUR"), async () => {}, client([insight(100)]), "2026-11-30");
    const [row] = await db.select().from(schema.adInsights).where(eq(schema.adInsights.adId, "a1"));
    expect(row).toMatchObject({ spend: 110, purchaseValue: 44, currency: "EUR", originalSpend: 100, originalValue: 40, fxDate: "2026-11-30", fxSource: "ecb" });
  });

  it("stops with a clear message when no rate exists, instead of mixing currencies", async () => {
    await expect(syncMeta(db, conn("RSD"), async () => {}, client([insight(5000)]), "2026-11-30")).rejects.toThrow(/No exchange rate from RSD to USD/);
  });

  it("a new shop currency resets the Meta position so spend is converted again", async () => {
    await db.insert(schema.connections).values({ ...conn("EUR"), cursor: "2026-11-30" }).onConflictDoNothing();
    expect(await applyShopCurrency(db, 1, "EUR", "Europe/Berlin")).toBe("USD");
    const [meta] = await db.select().from(schema.connections).where(eq(schema.connections.provider, "meta"));
    expect(meta!.cursor).toBeNull();
    expect(await applyShopCurrency(db, 1, "EUR", "Europe/Berlin")).toBeNull();
  });
});

describe("cross rates through the reporting currency", () => {
  const ecb = new DailyRates([{ day: "2026-11-30", currency: "USD", perEur: 1.1, source: "ecb" }]);
  it("the owner's case: reporting EUR, 1 RSD = 0.00852 EUR → EUR spend converts into RSD", () => {
    const c = ecb.conversion("2026-12-01", "EUR", "RSD", { base: "EUR", rates: { RSD: 0.00852 } });
    expect(c).toMatchObject({ source: "typed", approx: true });
    expect(c!.rate).toBeCloseTo(1 / 0.00852, 6);
    // and back
    expect(ecb.conversion("2026-12-01", "RSD", "EUR", { base: "EUR", rates: { RSD: 0.00852 } })!.rate).toBeCloseTo(0.00852, 8);
  });
  it("a typed rate in the other direction (reporting RSD, 1 EUR = 117.2 RSD) works too", () => {
    expect(ecb.conversion("2026-12-01", "EUR", "RSD", { base: "RSD", rates: { EUR: 117.2 } })!.rate).toBeCloseTo(117.2, 8);
  });
  it("one side from the ECB, the other typed in the reporting currency: EUR → USD (ECB) → RSD (typed)", () => {
    // Reporting USD, only RSD typed: 1 RSD = 0.0094 USD; 1 EUR = 1.1 USD on 2026-11-30.
    const c = ecb.conversion("2026-12-01", "EUR", "RSD", { base: "USD", rates: { RSD: 0.0094 } });
    expect(c).toMatchObject({ source: "typed", rateDate: "2026-11-30", approx: true });
    expect(c!.rate).toBeCloseTo(1.1 / 0.0094, 6);
    const back = ecb.conversion("2026-12-01", "RSD", "EUR", { base: "USD", rates: { RSD: 0.0094 } });
    expect(back!.rate).toBeCloseTo(0.0094 / 1.1, 8);
  });
  it("still null when nothing links the two", () => {
    expect(ecb.conversion("2026-12-01", "EUR", "RSD", { base: "USD", rates: { GBP: 1.3 } })).toBeNull();
  });
});

describe("Meta spend into an RSD store with a typed-in rate (PGlite)", () => {
  it("syncs, converts and clears the 'no rate' warning once a rate exists", async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: "./drizzle" });
    const db = pg as unknown as Db;
    (globalThis as unknown as { __fxHistFetchedAt?: number }).__fxHistFetchedAt = Date.now();
    await saveDailyRates(db, [{ day: "2026-11-30", perEur: { USD: 1.1 } }]);
    await db.insert(schema.settings).values({ id: 1, currency: "RSD", timezone: "Europe/Belgrade" }).onConflictDoUpdate({ target: schema.settings.id, set: { currency: "RSD" } });
    const conn = { storeId: 1, provider: "meta", account: "act_9", encryptedToken: "", cursor: "2026-11-30", lastSyncedAt: null, createdAt: new Date(), currency: "EUR", timezone: null, warning: "old: no exchange rate" } as const;
    await db.insert(schema.connections).values(conn);
    const page = [{ date: "2026-11-30", adId: "r1", adName: "Ad", adsetId: "s1", adsetName: "Set", campaignId: "c1", campaignName: "Camp", spend: 10, impressions: 10, clicks: 1, purchases: 0, purchaseValue: 0 }] as ParsedInsight[];
    const client = { async *insights() { yield page; } } as unknown as MetaClient;

    // No rate yet: stops with the message and the warning says so.
    await expect(syncMeta(db, conn, async () => {}, client, "2026-11-30")).rejects.toThrow(/No exchange rate from EUR to RSD/);
    let [m] = await db.select().from(schema.connections).where(eq(schema.connections.provider, "meta"));
    expect(m!.warning).toMatch(/no exchange rate between them/);

    // The owner types "1 RSD = 0.00852 EUR" with reporting EUR.
    await db.insert(schema.instance).values({ id: 1, reportingCurrency: "EUR", fxBase: "EUR", fxRates: { RSD: 0.00852 } }).onConflictDoUpdate({ target: schema.instance.id, set: { reportingCurrency: "EUR", fxBase: "EUR", fxRates: { RSD: 0.00852 } } });
    const res = await syncMeta(db, { ...conn, warning: m!.warning }, async () => {}, client, "2026-11-30");
    expect(res.records).toBe(1);
    const [row] = await db.select().from(schema.adInsights).where(eq(schema.adInsights.adId, "r1"));
    expect(row).toMatchObject({ currency: "EUR", originalSpend: 10, fxSource: "typed" });
    expect(row!.spend).toBeCloseTo(1173.71, 2);
    [m] = await db.select().from(schema.connections).where(eq(schema.connections.provider, "meta"));
    expect(m!.warning).toMatch(/spend is converted into RSD/);
  });
});

describe("round 4: the 'no exchange rate' warning follows the rates while the Meta token is invalid", () => {
  it("refreshConversionNotes and the offline note need no Meta request", async () => {
    const { conversionNote, isMissingRateMessage, refreshConversionNotes } = await import("@/lib/fx-daily");
    const { isMetaTokenError, META_TOKEN_ERROR } = await import("@/lib/meta/client");
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: "./drizzle" });
    const db = pg as unknown as Db;
    (globalThis as unknown as { __fxHistFetchedAt?: number }).__fxHistFetchedAt = Date.now();
    await saveDailyRates(db, [{ day: "2026-11-30", perEur: { USD: 1.1 } }]);
    await db.insert(schema.settings).values({ id: 1, currency: "RSD", timezone: "Europe/Belgrade" }).onConflictDoUpdate({ target: schema.settings.id, set: { currency: "RSD" } });
    // An expired token: encryptedToken is garbage, nothing may try to use it.
    await db.insert(schema.connections).values({ storeId: 1, provider: "meta", account: "act_9", encryptedToken: "not-decryptable", currency: "EUR", warning: null });
    await refreshConversionNotes(db, async () => {
      throw new Error("offline");
    });
    let [m] = await db.select().from(schema.connections).where(eq(schema.connections.provider, "meta"));
    expect(m!.warning).toMatch(/no exchange rate between them/);
    expect((await conversionNote(db, "EUR", "RSD", undefined, { offline: true })).missing).toBe(true);

    await db.insert(schema.instance).values({ id: 1, reportingCurrency: "EUR", fxBase: "EUR", fxRates: { RSD: 0.00852 } }).onConflictDoUpdate({ target: schema.instance.id, set: { reportingCurrency: "EUR", fxBase: "EUR", fxRates: { RSD: 0.00852 } } });
    expect((await conversionNote(db, "EUR", "RSD", undefined, { offline: true })).missing).toBe(false);
    await refreshConversionNotes(db, async () => {
      throw new Error("offline");
    });
    [m] = await db.select().from(schema.connections).where(eq(schema.connections.provider, "meta"));
    expect(m!.warning).toMatch(/spend is converted into RSD/);

    expect(isMissingRateMessage("No exchange rate from EUR to RSD for 2026-11-30. …")).toBe(true);
    expect(isMissingRateMessage(m!.warning)).toBe(false);
    expect(isMetaTokenError(META_TOKEN_ERROR)).toBe(true);
    expect(isMetaTokenError("Meta rejected the access token (expired or revoked). Create a new token and reconnect Meta.")).toBe(true);
    expect(META_TOKEN_ERROR).toMatch(/system-user token, which does not expire/);
  });
});
