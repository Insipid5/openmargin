import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { withPostgres } from "./pg-helper";

/**
 * 0.5.0 adds two migrations on top of 0.4.0 (0000–0007): 0008_cost_rules and 0009_switch_today.
 * A 0.4.0 install with data upgrades in place, and a fresh install gets the same tables, on PGlite
 * and (with TEST_DATABASE_URL) on Postgres.
 */

const journal = () => JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string; when: number }[] };

function migrationsBefore(lastTag: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "om-migrations-"));
  cpSync("./drizzle", dir, { recursive: true });
  const j = journal();
  j.entries = j.entries.filter((e) => e.tag < lastTag);
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify(j));
  return dir;
}

type Rows = (query: string) => Promise<Record<string, unknown>[]>;

/** What a 0.4.0 store holds, written with plain SQL against the 0.4.0 schema. */
const SEED_04 = [
  `insert into settings (id, currency, monthly_fixed_costs) values (1, 'EUR', 900) on conflict (id) do update set currency = 'EUR', monthly_fixed_costs = 900`,
  `insert into products (store_id, id, title) values (1, 'p1', 'Tent')`,
  `insert into variants (store_id, id, product_id, title, unit_cost) values (1, 'v1', 'p1', 'Default Title', 40)`,
  `insert into orders (store_id, id, name, created_at, updated_at, currency, gross_sales, total_price, gateway, shipping_method) values (1, 'o1', '#1', '2026-11-01T10:00:00Z', '2026-11-01T10:00:00Z', 'EUR', 100, 100, 'shopify_payments', 'DHL')`,
  `insert into order_lines (store_id, id, order_id, variant_id, title, quantity, unit_price) values (1, 'l1', 'o1', 'v1', 'Tent', 1, 100)`,
  `insert into manual_ad_spend (store_id, date, channel, spend) values (1, '2026-11-01', 'google', 12)`,
];

async function checkUpgraded(db: ReturnType<typeof drizzle<typeof schema>>, rows: Rows) {
  // 0.4.0 data is untouched; the new order columns are empty until "Re-read order details".
  const [order] = await db.select().from(schema.orders);
  expect(order).toMatchObject({ id: "o1", grossSales: 100, gateway: "shopify_payments", weightGrams: null, shipCountry: null, salesChannel: null, shippingCarrier: null });
  expect((await db.select().from(schema.settings))[0]).toMatchObject({ currency: "EUR", monthlyFixedCosts: 900 });
  expect(await db.select({ spend: schema.manualAdSpend.spend }).from(schema.manualAdSpend)).toEqual([{ spend: 12 }]);
  // The new tables are there, empty, and take rows.
  for (const t of ["cost_rules", "expenses", "order_cost_overrides", "store_prefs", "ad_ingest", "ad_campaign_spend", "import_batches"])
    expect((await rows(`select count(*)::int as n from ${t}`))[0], t).toEqual({ n: 0 });
  await db.insert(schema.expenses).values({ storeId: 1, name: "Rent", amount: 500, startDate: "2026-11-01" });
  await db.insert(schema.storePrefs).values({ storeId: 1, monthlyProfitGoal: 15000, homePage: "today" });
  await db.insert(schema.importBatches).values({ storeId: 1, target: "expenses", fileHash: "h" });
  expect((await db.select().from(schema.storePrefs))[0]).toMatchObject({ monthlyProfitGoal: 15000, homePage: "today", setup: {} });
  // Both migrations are recorded once, in order.
  const applied = await rows(`select count(*)::int as n from drizzle.__drizzle_migrations`);
  expect(applied[0]).toEqual({ n: journal().entries.length });
}

describe("0.4.0 → 0.5.0 migrations", () => {
  it("numbers the migrations 0008_cost_rules then 0009_switch_today, each with its snapshot", () => {
    const tags = journal().entries.map((e) => e.tag);
    expect(tags.slice(8, 10)).toEqual(["0008_cost_rules", "0009_switch_today"]);
    const entries = journal().entries;
    entries.forEach((e, i) => {
      expect(e.idx).toBe(i);
      if (i) expect(e.when).toBeGreaterThan(entries[i - 1]!.when);
    });
    const s8 = JSON.parse(readFileSync("./drizzle/meta/0008_snapshot.json", "utf8"));
    const s9 = JSON.parse(readFileSync("./drizzle/meta/0009_snapshot.json", "utf8"));
    expect(s9.prevId).toBe(s8.id);
    expect(Object.keys(s9.tables)).toEqual(expect.arrayContaining(["public.store_prefs", "public.ad_ingest", "public.ad_campaign_spend", "public.import_batches", "public.expenses"]));
  });

  it("upgrades a 0.4.0 install with data on PGlite", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: migrationsBefore("0008") });
    for (const q of SEED_04) await client.exec(q);
    await migrate(db, { migrationsFolder: "./drizzle" });
    await checkUpgraded(db, async (q) => (await client.query<Record<string, unknown>>(q)).rows);
    // Running the migrations again (every start does) changes nothing.
    await migrate(db, { migrationsFolder: "./drizzle" });
    expect((await client.query<{ n: number }>(`select count(*)::int as n from expenses`)).rows[0]).toEqual({ n: 1 });
  });

  it("creates every 0.5.0 table on a fresh PGlite install", async () => {
    const db = drizzle(new PGlite(), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.insert(schema.costRules).values({ storeId: 1, kind: "shipping", name: "DHL", fixedCents: 500 });
    await db.insert(schema.adCampaignSpend).values({ storeId: 1, date: "2026-11-01", channel: "google", campaignId: "c1", campaignName: "Brand", spend: 10, source: "script" });
    expect(await db.select({ n: schema.costRules.name }).from(schema.costRules).orderBy(asc(schema.costRules.id))).toEqual([{ n: "DHL" }]);
    expect(await db.select().from(schema.adCampaignSpend).where(eq(schema.adCampaignSpend.storeId, 1))).toHaveLength(1);
  });

  it.skipIf(!process.env.TEST_DATABASE_URL)("upgrades a 0.4.0 install with data on Postgres", async () => {
    await withPostgres(
      async (db, sql) => {
        await (await import("drizzle-orm/postgres-js/migrator")).migrate(db, { migrationsFolder: migrationsBefore("0008") });
        for (const q of SEED_04) await sql.unsafe(q);
        await (await import("drizzle-orm/postgres-js/migrator")).migrate(db, { migrationsFolder: "./drizzle" });
        await checkUpgraded(db as unknown as ReturnType<typeof drizzle<typeof schema>>, async (q) => [...(await sql.unsafe(q))] as Record<string, unknown>[]);
      },
      { migrationsFolder: null },
    );
  });

  it.skipIf(!process.env.TEST_DATABASE_URL)("creates every 0.5.0 table on a fresh Postgres install", async () => {
    await withPostgres(async (_db, sql) => {
      const tables = (await sql.unsafe(`select table_name from information_schema.tables where table_schema = 'public'`)).map((r) => r.table_name as string);
      expect(tables).toEqual(expect.arrayContaining(["cost_rules", "expenses", "order_cost_overrides", "store_prefs", "ad_ingest", "ad_campaign_spend", "import_batches"]));
    });
  });
});
