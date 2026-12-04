import { readFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { runImport, undoLastImport, type ImportInput } from "@/lib/switch/apply";
import {
  applyMapping,
  autoMap,
  channelOf,
  detectPreset,
  missingFields,
  readFile,
  suggest,
  type CogsRecord,
  type ExpenseRecord,
  type SpendRecord,
} from "@/lib/switch/mapping";
import { detectDateOrder, detectDelimiter, parseAmount, parseDay } from "@/lib/switch/parse";
import { PRESETS, TARGETS } from "@/lib/switch/presets";
import { crc32, zip } from "@/lib/zip";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures/switch", name), "utf8");

describe("reading other tools' files", () => {
  it("parses amounts the way spreadsheets write them", () => {
    expect(parseAmount("€ 4,80")).toBe(4.8);
    expect(parseAmount("4,80 €")).toBe(4.8);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("1,234")).toBe(1234);
    expect(parseAmount("0,500")).toBe(0.5);
    expect(parseAmount("CHF 1'250.00")).toBe(1250);
    expect(parseAmount("$12")).toBe(12);
    expect(parseAmount("(12.00)")).toBe(-12);
    expect(parseAmount("-3.5")).toBe(-3.5);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("--")).toBeNull();
    expect(parseAmount("abc")).toBeNaN();
  });

  it("reads dates in ISO, dotted, slash and month-name forms", () => {
    expect(parseDay("2026-12-03")).toBe("2026-12-03");
    expect(parseDay("2026-12-03 00:00:00")).toBe("2026-12-03");
    expect(parseDay("03.12.2026")).toBe("2026-12-03");
    expect(parseDay("29/11/2026")).toBe("2026-11-29");
    expect(parseDay("11/29/2026")).toBe("2026-11-29");
    expect(parseDay("03/04/2026", "dmy")).toBe("2026-04-03");
    expect(parseDay("03/04/2026", "mdy")).toBe("2026-03-04");
    expect(parseDay("Dec 3, 2026")).toBe("2026-12-03");
    expect(parseDay("3 December 2026")).toBe("2026-12-03");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("Total")).toBeNull();
    expect(detectDateOrder(["11/29/2026", "11/30/2026"])).toBe("mdy");
    expect(detectDateOrder(["29/11/2026"])).toBe("dmy");
    expect(detectDateOrder(["03/04/2026"])).toBe("ambiguous");
  });

  it("finds the delimiter and keeps a decimal comma in one cell", () => {
    expect(detectDelimiter("a;b;c\n1;2,5;3\n")).toBe(";");
    expect(detectDelimiter("a\tb\n1\t2\n")).toBe("\t");
    expect(detectDelimiter('a,b\n"1,5",2\n')).toBe(",");
    const t = readFile(fixture("trueprofit-costs.csv"));
    expect(t.delimiter).toBe(";");
    expect(t.rows[0]!.cells[4]).toBe("€ 31,50");
  });

  it("skips the title lines above a Google Ads report's header", () => {
    const t = readFile(fixture("google-ads-report.csv"));
    expect(t.headerRow).toBe(2);
    expect(t.headers[0]).toBe("Day");
  });
});

/** Every preset is recognised from its fixture and maps every column it names. */
const PRESET_FIXTURES: Record<string, string> = {
  "shopify-products": "shopify-products.csv",
  "lifetimely-costs": "lifetimely-costs.csv",
  "beprofit-costs": "beprofit-costs.csv",
  "trueprofit-costs": "trueprofit-costs.csv",
  "trueprofit-costs-v2": "trueprofit-costs-v2.csv",
  "triplewhale-ads": "triplewhale-ads.csv",
  "triplewhale-expenses": "triplewhale-expenses.csv",
  "google-ads-report": "google-ads-report.csv",
  "tiktok-ads-report": "tiktok-ads-report.csv",
  "microsoft-ads-report": "microsoft-ads-report.csv",
  "pinterest-ads-report": "pinterest-ads-report.csv",
};

describe("presets", () => {
  for (const [id, file] of Object.entries(PRESET_FIXTURES)) {
    it(`${id} is detected and leaves no required field unmapped`, () => {
      const table = readFile(fixture(file));
      const preset = detectPreset(table.headers);
      expect(preset?.id).toBe(id);
      const s = suggest(table);
      expect(s.target).toBe(preset!.target);
      // Every field the preset documents is found in the file.
      for (const field of Object.keys(preset!.columns)) {
        if (field === "effectiveFrom") continue;
        const present = preset!.columns[field]!.some((h) =>
          table.headers.some(
            (x) =>
              x
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, " ")
                .trim() ===
              h
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, " ")
                .trim(),
          ),
        );
        if (present) expect(s.mapping[field], `${id}.${field}`).not.toBeNull();
      }
      expect(missingFields(s.target!, s.mapping, { channel: preset!.channel ?? null })).toEqual([]);
      const out = applyMapping(table, s.target!, s.mapping, { channel: preset!.channel ?? null, currency: "USD" });
      expect(out.records.length).toBeGreaterThan(0);
    });
  }

  it("marks every competitor's format beta and documents a source", () => {
    for (const p of PRESETS) {
      expect(p.source).toBeTruthy();
      if (!p.id.startsWith("openmargin-")) expect(p.beta, p.id).toBe(true);
    }
    expect(Object.keys(TARGETS)).toEqual(["cogs", "ad_spend", "expenses"]);
  });

  it("knows channel names as tools write them", () => {
    expect(channelOf("Google Ads")).toBe("google");
    expect(channelOf("google-ads")).toBe("google");
    expect(channelOf("TIKTOK")).toBe("tiktok");
    expect(channelOf("Microsoft Advertising")).toBe("bing");
    expect(channelOf("facebook-ads")).toBeNull();
  });
});

describe("OpenMargin's own export re-imports", () => {
  const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  it("the export's ad spend, campaign and COGS files are recognised by the OpenMargin presets", async () => {
    const { getTableColumns } = await import("drizzle-orm");
    const header = (t: Parameters<typeof getTableColumns>[0]) => Object.keys(getTableColumns(t)).map(snake);
    expect(detectPreset(header(schema.manualAdSpend))?.id).toBe("openmargin-spend");
    expect(detectPreset(header(schema.adCampaignSpend))?.id).toBe("openmargin-spend");
    expect(detectPreset(header(schema.cogsLedger))?.id).toBe("openmargin-cogs");
    const t = readFile(`${header(schema.adCampaignSpend).join(",")}\n1,2026-11-01,google,111,Brand,12.5,90,3,1,40,,,,,,,file,2026-11-02T00:00:00Z\n`);
    const s = suggest(t);
    const out = applyMapping(t, s.target!, s.mapping, { currency: "USD" });
    expect(out.records).toMatchObject([
      { date: "2026-11-01", channel: "google", campaignId: "111", campaignName: "Brand", spend: 12.5, clicks: 3, impressions: 90 },
    ]);
  });
});

describe("mapping a file into records", () => {
  it("reads TrueProfit's Version 2 file by variant ID and skips bundle rows", () => {
    const t = readFile(fixture("trueprofit-costs-v2.csv"));
    const out = applyMapping(t, "cogs", suggest(t).mapping);
    expect((out.records as CogsRecord[]).map((r) => [r.variantId, r.unitCost])).toEqual([
      ["44001", 31.5],
      ["44002", 17.2],
    ]);
  });

  it("reads costs, skips blank costs and rows without SKU, and parses € 31,50", () => {
    const t = readFile(fixture("trueprofit-costs.csv"));
    const s = suggest(t);
    const out = applyMapping(t, "cogs", s.mapping);
    expect(out.records).toEqual([
      { line: 2, variantId: null, sku: "GR-01", effectiveFrom: "2000-01-01", unitCost: 31.5 },
      { line: 3, variantId: null, sku: "PO-S", effectiveFrom: "2000-01-01", unitCost: 17.2 },
    ]);
    const shop = readFile(fixture("shopify-products.csv"));
    const sp = applyMapping(shop, "cogs", suggest(shop).mapping, { effectiveFrom: "2026-01-01" });
    expect((sp.records as CogsRecord[]).map((r) => [r.sku, r.unitCost, r.effectiveFrom])).toEqual([
      ["GR-01", 31.5, "2026-01-01"],
      ["PO-S", 17.2, "2026-01-01"],
      ["ZZ-404", 4, "2026-01-01"],
    ]);
  });

  it("drops exact duplicate lines and adds up split rows of one campaign and day", () => {
    const csv = "date,channel,campaign,spend\n2026-11-01,google,Brand,10\n2026-11-01,google,Brand,10\n2026-11-01,google,Brand,5\n2026-11-01,google,Generic,1\n";
    const t = readFile(csv);
    const out = applyMapping(t, "ad_spend", autoMap(t.headers, "ad_spend"));
    expect(out.duplicates).toBe(1);
    expect(out.merged).toBe(1);
    expect((out.records as SpendRecord[]).map((r) => [r.campaignName, r.spend])).toEqual([
      ["Brand", 15],
      ["Generic", 1],
    ]);
  });

  it("skips Meta rows and the report's total line, and lists every rejected row with its reason", () => {
    const tw = readFile(fixture("triplewhale-ads.csv"));
    const out = applyMapping(tw, "ad_spend", suggest(tw).mapping, { currency: "USD" });
    expect((out.records as SpendRecord[]).map((r) => r.channel)).toEqual(["google", "google", "tiktok"]);
    expect(out.rejected).toEqual([{ line: 4, reason: "Meta spend is synced from the Meta connection; skipped." }]);
    const g = readFile(fixture("google-ads-report.csv"));
    const gs = applyMapping(g, "ad_spend", suggest(g).mapping, { channel: "google" });
    expect((gs.records as SpendRecord[]).map((r) => [r.campaignName, r.spend, r.currency, r.impressions])).toEqual([
      ["Search - Brand", 1234.56, "EUR", 20000],
      ["Performance Max", 10, "EUR", 400],
    ]);
    expect(gs.rejected).toEqual([]);
    const bad = readFile("date,channel,spend\nyesterday,google,4\n2026-11-01,snapchat,4\n2026-11-01,google,-4\n2026-11-01,google,four\n");
    const b = applyMapping(bad, "ad_spend", autoMap(bad.headers, "ad_spend"));
    expect(b.records).toEqual([]);
    expect(b.rejected.map((r) => r.line)).toEqual([2, 3, 4, 5]);
    expect(b.rejected[1]!.reason).toContain("snapchat");
  });

  it("reads expenses with recurrence and type", () => {
    const t = readFile(fixture("triplewhale-expenses.csv"));
    const out = applyMapping(t, "expenses", suggest(t).mapping);
    expect((out.records as ExpenseRecord[]).map((r) => [r.name, r.amount, r.kind, r.recurrence, r.end])).toEqual([
      ["Shopify plan", 79, "fixed", "monthly", null],
      ["Agency", 10, "ad_spend_pct", "monthly", "2026-12-31"],
      ["Photo shoot", 1200, "fixed", "once", null],
    ]);
  });

  it("says which required fields still need a column", () => {
    const t = readFile("foo,bar\n1,2\n");
    expect(missingFields("cogs", autoMap(t.headers, "cogs"))).toEqual(["Unit cost", "Variant ID or SKU"]);
    expect(missingFields("ad_spend", autoMap(t.headers, "ad_spend"))).toContain("Channel (a column or one for the whole file)");
  });
});

describe("importing into a store (PGlite)", () => {
  let db: Db;
  beforeAll(async () => {
    db = drizzle(new PGlite(), { schema }) as unknown as Db;
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    await db.insert(schema.settings).values({ id: 1, currency: "USD" }).onConflictDoNothing();
    await db.insert(schema.products).values([
      { storeId: 1, id: "p1", title: "Hand Grinder" },
      { storeId: 1, id: "p2", title: "Pour-over Kit" },
    ]);
    await db.insert(schema.variants).values([
      { storeId: 1, id: "9001", productId: "p1", title: "Default Title", sku: "GR-01", price: 89 },
      { storeId: 1, id: "9002", productId: "p2", title: "Small", sku: "PO-S", price: 49 },
      { storeId: 1, id: "9003", productId: "p2", title: "Large", sku: "PO-L", price: 59 },
    ]);
    await db.insert(schema.cogsLedger).values({ storeId: 1, variantId: "9002", effectiveFrom: "2026-01-01", unitCost: 15, source: "manual" });
  });

  const input = (file: string, over: Partial<ImportInput> = {}): ImportInput => {
    const text = fixture(file);
    const s = suggest(readFile(text));
    return { text, target: s.target!, presetId: s.preset?.id ?? null, mapping: s.mapping, options: { effectiveFrom: "2026-01-01" }, fileName: file, ...over };
  };

  it("checks without writing, lists unknown SKUs, imports, is idempotent and undoes exactly", async () => {
    const ledger = async () =>
      (await db.select().from(schema.cogsLedger).where(eq(schema.cogsLedger.storeId, 1)))
        .map((e) => `${e.variantId}@${e.effectiveFrom}=${e.unitCost}/${e.source}`)
        .sort();
    const before = await ledger();
    const dry = await runImport(db, 1, input("shopify-products.csv"), { commit: false });
    expect(dry).toMatchObject({ added: 1, changed: 1, unchanged: 0, batchId: null });
    expect(dry.skipped).toEqual([{ line: 5, reason: "SKU ZZ-404 is not in this store." }]);
    expect(await ledger()).toEqual(before);

    const done = await runImport(db, 1, input("shopify-products.csv"), { commit: true });
    expect(done.batchId).toBeTypeOf("number");
    expect(await ledger()).toEqual(["9001@2026-01-01=31.5/csv", "9002@2026-01-01=17.2/csv"]);

    const again = await runImport(db, 1, input("shopify-products.csv"), { commit: true });
    expect(again).toMatchObject({ added: 0, changed: 0, unchanged: 2 });
    expect(again.importedBefore).not.toBeNull();
    expect(await ledger()).toEqual(["9001@2026-01-01=31.5/csv", "9002@2026-01-01=17.2/csv"]);

    // Undo the empty second import, then the first: back to the manual entry only.
    await undoLastImport(db, 1);
    await undoLastImport(db, 1);
    expect(await ledger()).toEqual(before);
    expect(await undoLastImport(db, 1)).toBeNull();
  });

  it("imports campaign report days, replaces them on re-import and keeps day totals in manual spend", async () => {
    const spend = async () =>
      (
        await db
          .select()
          .from(schema.manualAdSpend)
          .where(and(eq(schema.manualAdSpend.storeId, 1), eq(schema.manualAdSpend.channel, "tiktok")))
      )
        .map((r) => `${r.date}=${r.spend}`)
        .sort();
    await db.insert(schema.manualAdSpend).values({ storeId: 1, date: "2026-11-29", channel: "tiktok", spend: 999 });
    const r = await runImport(db, 1, input("tiktok-ads-report.csv"), { commit: true });
    expect(r).toMatchObject({ added: 1, changed: 1, unchanged: 0 });
    expect(await spend()).toEqual(["2026-11-29=95", "2026-11-30=60.25"]);
    const campaigns = await db.select().from(schema.adCampaignSpend).where(eq(schema.adCampaignSpend.storeId, 1));
    expect(campaigns.map((c) => `${c.date}/${c.campaignId}=${c.spend}/${c.source}`).sort()).toEqual([
      "2026-11-29/1789001=57/file",
      "2026-11-29/1789002=38/file",
      "2026-11-30/1789001=60.25/file",
    ]);
    const again = await runImport(db, 1, input("tiktok-ads-report.csv"), { commit: true });
    expect(again).toMatchObject({ added: 0, changed: 0, unchanged: 2 });
    expect(await spend()).toEqual(["2026-11-29=95", "2026-11-30=60.25"]);
    await undoLastImport(db, 1);
    await undoLastImport(db, 1);
    expect(await spend()).toEqual(["2026-11-29=999"]);
    expect(await db.select().from(schema.adCampaignSpend).where(eq(schema.adCampaignSpend.storeId, 1))).toEqual([]);
  });

  it("converts spend in another currency at that day's rate", async () => {
    await db.insert(schema.fxDaily).values([
      { day: "2026-11-29", currency: "USD", perEur: 1.1, source: "manual" },
      { day: "2026-11-29", currency: "EUR", perEur: 1, source: "manual" },
    ]);
    const fail = async () => new Response("no", { status: 503 });
    await runImport(db, 1, input("google-ads-report.csv", { options: { channel: "google" } }), { commit: true, fetch: fail });
    const [row] = await db
      .select()
      .from(schema.manualAdSpend)
      .where(and(eq(schema.manualAdSpend.storeId, 1), eq(schema.manualAdSpend.channel, "google")));
    expect(row).toMatchObject({ date: "2026-11-29", spend: 1369.02, currency: "EUR", originalSpend: 1244.56 });
  });

  it("imports an expenses file into the cost rules' ledger (more in v05-expense-import)", async () => {
    const r = await runImport(db, 1, input("triplewhale-expenses.csv"), { commit: true });
    expect(r).toMatchObject({ added: 3, warnings: [] });
    expect(await runImport(db, 1, input("triplewhale-expenses.csv"), { commit: true })).toMatchObject({ added: 0, changed: 0, unchanged: 3 });
    await undoLastImport(db, 1);
    await undoLastImport(db, 1);
    expect(await db.select().from(schema.expenses).where(eq(schema.expenses.storeId, 1))).toEqual([]);
  });
});

describe("export zip", () => {
  it("writes a zip whose entries inflate back to the same bytes", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    const files = [
      { name: "a.csv", data: "x,y\n1,2\n" },
      { name: "b.json", data: JSON.stringify({ ok: true }) },
    ];
    const buf = zip(files, new Date("2026-12-04T10:00:00Z"));
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50);
    expect(buf.readUInt16LE(buf.length - 12)).toBe(2);
    let offset = 0;
    for (const f of files) {
      const nameLen = buf.readUInt16LE(offset + 26);
      const size = buf.readUInt32LE(offset + 18);
      const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString();
      const data = inflateRawSync(buf.subarray(offset + 30 + nameLen, offset + 30 + nameLen + size)).toString();
      expect(name).toBe(f.name);
      expect(data).toBe(f.data);
      offset += 30 + nameLen + size;
    }
  });
});
