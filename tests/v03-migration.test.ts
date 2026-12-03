import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

/**
 * Migration 0005 moves a single-store install into store 1. It is run on a database
 * at 0.2.0 (migrations up to 0004) holding data of every kind, on PGlite and, when
 * TEST_DATABASE_URL points at an empty Postgres database, on Postgres too.
 */

function migrationsBefore(lastTag: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "om-migrations-"));
  cpSync("./drizzle", dir, { recursive: true });
  const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.filter((e) => e.tag < lastTag);
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify(journal));
  return dir;
}

type Exec = (query: string) => Promise<unknown>;

/** Rows a 0.2.0 install would have, written with plain SQL against the old schema. */
async function seedLegacy(exec: Exec) {
  await exec(`insert into settings (id, currency, timezone, theme, session_epoch, pseudonym_key) values (1, 'CHF', 'Europe/Zurich', 'halo', 3, 'v1.k.e.y')`);
  await exec(`insert into connections (provider, account, encrypted_token, cursor) values ('shopify', 'alpine-gear.myshopify.com', 'v1.a.b.c', '2026-11-01'), ('meta', 'act_1', 'v1.a.b.c', '2026-11-30')`);
  await exec(`insert into products (id, title) values ('p1', 'Tent')`);
  await exec(`insert into variants (id, product_id, title, unit_cost) values ('v1', 'p1', 'Default Title', 40)`);
  await exec(`insert into customers (id, first_order_at) values ('c_1', '2026-11-01T10:00:00Z')`);
  await exec(`insert into orders (id, name, created_at, updated_at, currency, customer_id, gross_sales, total_price) values ('o1', '#1', '2026-11-01T10:00:00Z', '2026-11-01T10:00:00Z', 'CHF', 'c_1', 100, 100)`);
  await exec(`insert into order_lines (id, order_id, variant_id, title, quantity, unit_price) values ('l1', 'o1', 'v1', 'Tent', 1, 100)`);
  await exec(`insert into refunds (id, order_id, created_at, amount) values ('r1', 'o1', '2026-11-03T10:00:00Z', 10)`);
  await exec(`insert into ad_insights (date, ad_id, ad_name, adset_id, adset_name, campaign_id, campaign_name, spend) values ('2026-11-01', 'a1', 'Ad', 's1', 'Set', 'c1', 'Campaign', 25)`);
  await exec(`insert into manual_ad_spend (date, channel, spend) values ('2026-11-01', 'google', 12)`);
  await exec(`insert into cogs_ledger (variant_id, effective_from, unit_cost) values ('v1', '2026-10-01', 39)`);
  await exec(`insert into sync_runs (provider, status) values ('shopify', 'success')`);
  await exec(`insert into alert_rules (kind, enabled, threshold) values ('profit_below', true, 100)`);
  await exec(`insert into notification_channels (kind, display, encrypted_config) values ('slack', 'hooks.slack.com/…/x', 'v1.a.b.c')`);
  await exec(`insert into notification_log (kind, day, status) values ('digest', '2026-11-01', 'sent')`);
  await exec(`insert into api_tokens (name, token_hash, prefix) values ('Sheets', 'hash1', 'om_abc')`);
}

const STORE_TABLES = ["orders", "order_lines", "refunds", "customers", "products", "variants", "ad_insights", "manual_ad_spend", "cogs_ledger", "sync_runs", "alert_rules", "notification_channels", "notification_log", "connections"];

async function checkUpgraded(db: ReturnType<typeof drizzle<typeof schema>>, rows: (query: string) => Promise<Record<string, unknown>[]>) {
  // Store 1 exists, named after the Shopify shop; new stores get the next id.
  const stores = await db.select().from(schema.stores).orderBy(asc(schema.stores.id));
  expect(stores.map((s) => [s.id, s.name])).toEqual([[1, "Alpine Gear"]]);
  // Every row of store data now belongs to store 1.
  for (const t of STORE_TABLES) {
    const r = await rows(`select count(*)::int as n, count(*) filter (where store_id = 1)::int as ones from ${t}`);
    expect(r[0], t).toEqual({ n: expect.any(Number), ones: r[0]!.n });
    expect(r[0]!.n, t).toBeGreaterThan(0);
  }
  // Existing API tokens can read store 1 only.
  expect((await db.select().from(schema.apiTokens))[0]).toMatchObject({ storeId: 1, createdBy: null });
  // Settings stay with store 1; the theme moved to the install-wide table.
  expect((await db.select().from(schema.settings))[0]).toMatchObject({ id: 1, currency: "CHF", pseudonymKey: "v1.k.e.y" });
  expect((await db.select().from(schema.instance))[0]).toMatchObject({ theme: "halo", reportingCurrency: "CHF" });
  // The connection keys are (store, provider): a second store can connect the same providers.
  await db.insert(schema.stores).values({ name: "Second" });
  const [second] = await db.select().from(schema.stores).where(eq(schema.stores.name, "Second"));
  expect(second!.id).toBe(2);
  await db.insert(schema.connections).values({ storeId: 2, provider: "shopify", account: "other.myshopify.com", encryptedToken: "x" });
  await db.insert(schema.orders).values({ storeId: 2, id: "o1", name: "#1", createdAt: new Date(), updatedAt: new Date(), currency: "EUR", grossSales: 1, totalPrice: 1 });
  expect((await rows(`select count(*)::int as n from orders where id = 'o1'`))[0]).toEqual({ n: 2 });
  // No default store: a row without one is refused.
  await expect(rows(`insert into orders (id, name, created_at, updated_at, currency, gross_sales, total_price) values ('o9', '#9', now(), now(), 'USD', 1, 1)`)).rejects.toThrow();
}

describe("migration 0005: single store → store 1", () => {
  it("moves a 0.2.0 install into store 1 on PGlite", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: migrationsBefore("0005") });
    await seedLegacy((q) => client.exec(q));
    await migrate(db, { migrationsFolder: "./drizzle" });
    await checkUpgraded(db, async (q) => (await client.query<Record<string, unknown>>(q)).rows);
  });

  it("creates store 1 on a fresh install", async () => {
    const db = drizzle(new PGlite(), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    expect(await db.select({ id: schema.stores.id, name: schema.stores.name }).from(schema.stores)).toEqual([{ id: 1, name: "My store" }]);
    const [next] = await db.insert(schema.stores).values({ name: "B" }).returning();
    expect(next!.id).toBe(2);
    expect((await db.execute(sql`select count(*)::int as n from users`)).rows[0]).toEqual({ n: 0 });
  });

  it.skipIf(!process.env.TEST_DATABASE_URL)("moves a 0.2.0 install into store 1 on Postgres", async () => {
    const { default: postgres } = await import("postgres");
    const { drizzle: pgDrizzle } = await import("drizzle-orm/postgres-js");
    const { migrate: pgMigrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await client.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
      const db = pgDrizzle(client, { schema });
      await pgMigrate(db, { migrationsFolder: migrationsBefore("0005") });
      await seedLegacy((q) => client.unsafe(q));
      await pgMigrate(db, { migrationsFolder: "./drizzle" });
      await checkUpgraded(db as unknown as ReturnType<typeof drizzle<typeof schema>>, async (q) => [...(await client.unsafe(q))] as Record<string, unknown>[]);
    } finally {
      await client.end();
    }
  });
});
