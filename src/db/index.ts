import "server-only";
import path from "node:path";
import { mkdirSync } from "node:fs";
import { eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

async function connect(): Promise<Db> {
  if (env.databaseUrl) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(env.databaseUrl, { max: 10, onnotice: () => {} });
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
    return db as unknown as Db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.join(env.dataDir, env.demo ? "demo-db" : "db");
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}

const globalForDb = globalThis as unknown as {
  __dbPromise?: Promise<Db>;
  __demoRefresher?: { refresh(db: Db): Promise<void> };
};

async function open(): Promise<Db> {
  const db = await connect();
  await markInterruptedRuns(db);
  if (!env.demo) {
    // Upgrade from versions that stored raw Shopify customer IDs. A failure must not stop the server.
    const { pseudonymiseStoredCustomers } = await import("@/lib/pseudonym");
    for (const store of await db.select({ id: schema.stores.id }).from(schema.stores)) {
      await pseudonymiseStoredCustomers(db, store.id).catch((err) =>
        console.error("[privacy] could not pseudonymise stored customer IDs:", err instanceof Error ? err.message : err),
      );
    }
  }
  return db;
}

async function getDemoRefresher() {
  if (!globalForDb.__demoRefresher) {
    const [{ ensureDemoData }, { DEMO_TIMEZONE }, { toDayKey }, { demoRefresher }] = await Promise.all([
      import("@/lib/demo/seed"),
      import("@/lib/demo/generate"),
      import("@/lib/metrics/dates"),
      import("@/lib/demo/refresh"),
    ]);
    globalForDb.__demoRefresher ??= demoRefresher<Db>(ensureDemoData, (d) => toDayKey(d, DEMO_TIMEZONE));
  }
  return globalForDb.__demoRefresher;
}

/**
 * Returns the database, running migrations on first use. A failed first connection
 * (Postgres not up yet) is not cached: the next call tries again. In demo mode the
 * data is regenerated whenever the demo's calendar day has changed, so it always ends today.
 */
export async function getDb(): Promise<Db> {
  globalForDb.__dbPromise ??= open().catch((err) => {
    globalForDb.__dbPromise = undefined;
    throw err;
  });
  const db = await globalForDb.__dbPromise;
  if (env.demo) await (await getDemoRefresher()).refresh(db);
  return db;
}

/**
 * Runs once per server process. A sync still marked "running" at this point was
 * cut off by a restart or crash; without this, "Sync now" would answer "A sync is
 * already running" until the run went stale.
 */
export async function markInterruptedRuns(db: Db) {
  await db
    .update(schema.syncRuns)
    .set({
      status: "error",
      finishedAt: new Date(),
      message: "Interrupted by a restart. Progress so far is saved; the next sync continues from there.",
    })
    .where(eq(schema.syncRuns.status, "running"));
}

export { schema };
