import { randomBytes } from "node:crypto";
import * as schema from "@/db/schema";

/**
 * Runs `fn` against a new, empty Postgres database next to TEST_DATABASE_URL's (created and dropped
 * here), so test files that use Postgres never share tables. `migrationsFolder: null` leaves it empty.
 */
export async function withPostgres<T>(
  fn: (db: import("drizzle-orm/postgres-js").PostgresJsDatabase<typeof schema>, sql: import("postgres").Sql) => Promise<T>,
  opts: { migrationsFolder?: string | null } = {},
): Promise<T> {
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const base = new URL(process.env.TEST_DATABASE_URL!);
  const name = `om_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(base.toString(), { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(client, { schema });
    const folder = opts.migrationsFolder === undefined ? "./drizzle" : opts.migrationsFolder;
    if (folder) await migrate(db, { migrationsFolder: folder });
    return await fn(db, client);
  } finally {
    await client.end();
    await admin.unsafe(`drop database if exists ${name} with (force)`);
    await admin.end();
  }
}
