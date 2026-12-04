import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { expensesForRange, type Expense } from "@/lib/metrics/cost-rules";
import { registerExpenseSink, runImport, undoLastImport, type ImportInput } from "@/lib/switch/apply";
import { expensesLedger } from "@/lib/switch/expense-sink";
import { readFile, suggest } from "@/lib/switch/mapping";
import { withPostgres } from "./pg-helper";

/**
 * The switch kit's expenses import writes into the cost rules' expenses ledger: same file twice
 * changes nothing, an entry typed in by hand is matched instead of doubled, a changed amount
 * updates the entry in place, and undo puts back exactly what was there.
 */

const TW = readFileSync(path.join(__dirname, "fixtures/switch/triplewhale-expenses.csv"), "utf8");

function input(text: string): ImportInput {
  const s = suggest(readFile(text));
  return { text, target: s.target!, presetId: s.preset?.id ?? null, mapping: s.mapping, options: {}, fileName: "expenses.csv" };
}

const ledger = async (db: Db, storeId: number) =>
  (await db.select().from(schema.expenses).where(eq(schema.expenses.storeId, storeId)).orderBy(asc(schema.expenses.id))).map(
    (e) => `${e.name}|${e.kind}|${e.kind === "fixed" ? e.amount : `${e.percent}%`}|${e.recurrence}|${e.startDate}..${e.endDate ?? ""}`,
  );

async function scenario(db: Db) {
  await db.insert(schema.stores).values({ id: 2, name: "Second" }).onConflictDoNothing();
  for (const id of [1, 2]) await db.insert(schema.settings).values({ id, currency: "USD" }).onConflictDoNothing();
  registerExpenseSink(expensesLedger);

  // Dry run: checked, nothing written.
  const dry = await runImport(db, 1, input(TW), { commit: false });
  expect(dry).toMatchObject({ added: 3, changed: 0, unchanged: 0, batchId: null, warnings: [] });
  expect(await ledger(db, 1)).toEqual([]);

  // Import: one entry per line; fixed amounts in amount, % of ad spend in percent.
  const first = await runImport(db, 1, input(TW), { commit: true });
  expect(first).toMatchObject({ added: 3, changed: 0, unchanged: 0 });
  const after = [
    "Shopify plan|fixed|79|monthly|2026-01-01..",
    "Agency|ad_spend_pct|10%|monthly|2026-06-01..2026-12-31",
    "Photo shoot|fixed|1200|once|2026-11-15..",
  ];
  expect(await ledger(db, 1)).toEqual(after);

  // The same file again: nothing changes, and the page can say it was imported before.
  const again = await runImport(db, 1, input(TW), { commit: true });
  expect(again).toMatchObject({ added: 0, changed: 0, unchanged: 3 });
  expect(again.importedBefore).not.toBeNull();
  expect(await ledger(db, 1)).toEqual(after);

  // A changed amount updates the entry in place (same id), the rest stay.
  const ids = (await db.select({ id: schema.expenses.id }).from(schema.expenses).where(eq(schema.expenses.storeId, 1))).map((r) => r.id).sort();
  const changed = await runImport(db, 1, input(TW.replace("Shopify plan,79", "Shopify plan,99")), { commit: true });
  expect(changed).toMatchObject({ added: 0, changed: 1, unchanged: 2 });
  expect((await ledger(db, 1))[0]).toBe("Shopify plan|fixed|99|monthly|2026-01-01..");
  expect((await db.select({ id: schema.expenses.id }).from(schema.expenses).where(eq(schema.expenses.storeId, 1))).map((r) => r.id).sort()).toEqual(ids);

  // Undo the change: 79 again. Undo the no-op import: nothing to restore. Undo the first: empty again.
  await undoLastImport(db, 1);
  expect(await ledger(db, 1)).toEqual(after);
  await undoLastImport(db, 1);
  expect(await ledger(db, 1)).toEqual(after);
  await undoLastImport(db, 1);
  expect(await ledger(db, 1)).toEqual([]);

  // Store 2 typed "shopify plan" in by hand (other case, outer spaces) with a channel: matched, not doubled, channel kept.
  await db.insert(schema.expenses).values({ storeId: 2, name: " shopify Plan ", kind: "fixed", amount: 79, recurrence: "monthly", startDate: "2026-01-01" });
  await db.insert(schema.expenses).values({ storeId: 2, name: "Agency", kind: "ad_spend_pct", percent: 8, recurrence: "monthly", startDate: "2026-06-01", channel: "meta" });
  const manual = await runImport(db, 2, input(TW), { commit: true });
  expect(manual).toMatchObject({ added: 1, changed: 1, unchanged: 1 });
  const rows2 = await db.select().from(schema.expenses).where(eq(schema.expenses.storeId, 2)).orderBy(asc(schema.expenses.id));
  expect(rows2.map((r) => [r.name, r.kind, r.kind === "fixed" ? r.amount : r.percent, r.endDate, r.channel])).toEqual([
    [" shopify Plan ", "fixed", 79, null, null],
    ["Agency", "ad_spend_pct", 10, "2026-12-31", "meta"],
    ["Photo shoot", "fixed", 1200, null, null],
  ]);
  expect(await ledger(db, 1)).toEqual([]);
  await undoLastImport(db, 2);
  const undone2 = await db.select().from(schema.expenses).where(eq(schema.expenses.storeId, 2)).orderBy(asc(schema.expenses.id));
  expect(undone2.map((r) => [r.name, r.kind === "fixed" ? r.amount : r.percent, r.endDate, r.channel])).toEqual([
    [" shopify Plan ", 79, null, null],
    ["Agency", 8, null, "meta"],
  ]);

  // Two lines for the same expense in one file: one entry, the later line wins.
  const dup = await runImport(db, 1, input("Title,Cost,Start date,Recurring\nRent,1000,2026-11-01,Yes\nRent,1100,2026-11-01,Yes\n"), { commit: true });
  expect(dup).toMatchObject({ records: 1, added: 1, merged: 1 });
  expect(await ledger(db, 1)).toEqual(["Rent|fixed|1100|monthly|2026-11-01.."]);

  // Imported entries are costed like typed ones: November rent 1,100 over its 30 days.
  const rows = await db.select().from(schema.expenses).where(eq(schema.expenses.storeId, 1));
  const asExpense = rows.map((r): Expense => ({ ...r, channel: r.channel as Expense["channel"] }));
  expect(expensesForRange(asExpense, "2026-11-01", "2026-11-30", new Map()).total).toBeCloseTo(1100, 6);
}

describe("expenses import into the cost rules' ledger", () => {
  it("is idempotent, matches typed-in entries and undoes exactly (PGlite)", async () => {
    const db = drizzle(new PGlite(), { schema }) as unknown as Db;
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    await scenario(db);
  });

  it.skipIf(!process.env.TEST_DATABASE_URL)("is idempotent, matches typed-in entries and undoes exactly (Postgres)", async () => {
    await withPostgres(async (db) => scenario(db as unknown as Db));
  });

  it("checks but refuses to write without a ledger", async () => {
    const db = drizzle(new PGlite(), { schema }) as unknown as Db;
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    registerExpenseSink(null);
    try {
      const dry = await runImport(db, 1, input(TW), { commit: false });
      expect(dry.added).toBe(3);
      expect(dry.warnings.join(" ")).toContain("expenses ledger");
      await expect(runImport(db, 1, input(TW), { commit: true })).rejects.toThrow(/expenses ledger/);
    } finally {
      registerExpenseSink(expensesLedger);
    }
  });
});
