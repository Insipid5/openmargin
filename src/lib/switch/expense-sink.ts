import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { expenses } from "@/db/schema";
import type { ExpenseSink } from "./apply";
import type { ExpenseRecord } from "./mapping";

/**
 * Imported expenses go into the cost rules' expenses ledger. A row of the file is the same expense
 * as a ledger entry when name (case and outer spaces ignored), start date and kind match, so a file
 * imported twice, or an entry typed in by hand and then imported, never becomes two entries.
 * Fixed expenses keep their value in `amount`; the `_pct` kinds in `percent`.
 */

type Row = typeof expenses.$inferSelect;
export type ExpenseBefore = { kind: "expense"; id: number; row: Omit<Row, "createdAt"> | null };

export const ledgerKey = (name: string, start: string, kind: string) => `${name.trim().toLowerCase()}|${start}|${kind}`;

const snapshot = (r: Row): Omit<Row, "createdAt"> => ({
  id: r.id,
  storeId: r.storeId,
  name: r.name,
  kind: r.kind,
  amount: r.amount,
  percent: r.percent,
  recurrence: r.recurrence,
  startDate: r.startDate,
  endDate: r.endDate,
  channel: r.channel,
});

const valueOf = (r: Pick<Row, "kind" | "amount" | "percent">) => (r.kind === "fixed" ? Number(r.amount) : Number(r.percent));

/** Ledger entries for these records' start dates, keyed like `expenseKey`; the oldest entry wins when a store has two. */
async function current(db: Db, storeId: number, records: ExpenseRecord[]) {
  const starts = [...new Set(records.map((r) => r.start))];
  const map = new Map<string, Row>();
  if (!starts.length) return map;
  const rows = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.storeId, storeId), inArray(expenses.startDate, starts)))
    .orderBy(expenses.id);
  for (const r of rows) {
    const k = ledgerKey(r.name, r.startDate, r.kind);
    if (!map.has(k)) map.set(k, r);
  }
  return map;
}

export const expensesLedger: ExpenseSink = {
  async existing(db, storeId, records) {
    const out = new Map<string, ExpenseRecord>();
    for (const [k, r] of await current(db, storeId, records))
      out.set(k, { line: 0, name: r.name, amount: valueOf(r), start: r.startDate, end: r.endDate, recurrence: r.recurrence, kind: r.kind, category: null });
    return out;
  },

  async write(db, storeId, records) {
    const found = await current(db, storeId, records);
    const before: ExpenseBefore[] = [];
    for (const rec of records) {
      const k = ledgerKey(rec.name, rec.start, rec.kind);
      const fixed = rec.kind === "fixed";
      const values = { amount: fixed ? rec.amount : 0, percent: fixed ? 0 : rec.amount, recurrence: rec.recurrence, endDate: rec.end };
      const cur = found.get(k);
      if (cur) {
        before.push({ kind: "expense", id: cur.id, row: snapshot(cur) });
        await db.update(expenses).set(values).where(and(eq(expenses.id, cur.id), eq(expenses.storeId, storeId)));
        found.set(k, { ...cur, ...values });
      } else {
        const [ins] = await db
          .insert(expenses)
          .values({ storeId, name: rec.name.trim(), kind: rec.kind, startDate: rec.start, channel: null, ...values })
          .returning();
        before.push({ kind: "expense", id: ins!.id, row: null });
        found.set(k, ins!);
      }
    }
    return before;
  },

  async restore(db, storeId, before) {
    for (const b of [...(before as ExpenseBefore[])].reverse()) {
      if (b.kind !== "expense") continue;
      if (b.row === null) await db.delete(expenses).where(and(eq(expenses.id, b.id), eq(expenses.storeId, storeId)));
      else {
        const { name, kind, amount, percent, recurrence, startDate, endDate, channel } = b.row;
        await db
          .update(expenses)
          .set({ name, kind, amount, percent, recurrence, startDate, endDate, channel })
          .where(and(eq(expenses.id, b.id), eq(expenses.storeId, storeId)));
      }
    }
  },
};
