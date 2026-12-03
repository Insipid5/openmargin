/*
 * Converting ad spend into a store's currency on the day it was spent. Pure, so the maths is unit-tested.
 * Rates are "units of currency per 1 EUR" per day (the ECB's form); a cross rate is perEur[to] / perEur[from].
 */

export interface DailyRateRow {
  day: string;
  currency: string;
  perEur: number;
  source: "ecb" | "manual";
}

export interface Conversion {
  /** Multiply an amount in `from` by this to get `to`. */
  rate: number;
  /** The day whose rate was used. */
  rateDate: string;
  source: "ecb" | "manual" | "typed";
  /** True when the rate is more than 7 days from the spend day (no closer rate known). */
  approx: boolean;
}

/** Typed-in rates from Settings (value of 1 unit of each currency in `base`), the last fallback. */
export interface TypedRates {
  base: string;
  rates: Record<string, number>;
}

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;

/** Rates indexed by day, each day's table with EUR = 1; manual rows win over ECB rows of the same day. */
export class DailyRates {
  private readonly days: string[];
  private readonly byDay = new Map<string, Record<string, { perEur: number; source: "ecb" | "manual" }>>();

  constructor(rows: readonly DailyRateRow[]) {
    for (const r of rows) {
      if (!(r.perEur > 0)) continue;
      const t = this.byDay.get(r.day) ?? {};
      const cur = t[r.currency];
      if (!cur || r.source === "manual" || cur.source !== "manual") t[r.currency] = { perEur: r.perEur, source: r.source };
      this.byDay.set(r.day, t);
    }
    this.days = [...this.byDay.keys()].sort();
  }

  private crossOn(day: string, from: string, to: string): { rate: number; source: "ecb" | "manual" } | null {
    const t = this.byDay.get(day);
    if (!t) return null;
    const f = from === "EUR" ? { perEur: 1, source: "ecb" as const } : t[from];
    const g = to === "EUR" ? { perEur: 1, source: "ecb" as const } : t[to];
    if (!f || !g) return null;
    return { rate: g.perEur / f.perEur, source: f.source === "manual" || g.source === "manual" ? "manual" : "ecb" };
  }

  /**
   * The rate for `day`: the latest known day on or before it (weekends and holidays use the last
   * working day), else the earliest known day after it; `approx` when more than 7 days away.
   */
  conversion(day: string, from: string, to: string, typed?: TypedRates): Conversion | null {
    if (from === to) return { rate: 1, rateDate: day, source: "ecb", approx: false };
    for (let i = this.days.length - 1; i >= 0; i--) {
      const d = this.days[i]!;
      if (d > day) continue;
      const c = this.crossOn(d, from, to);
      if (c) return { ...c, rateDate: d, approx: daysBetween(d, day) > 7 };
    }
    for (const d of this.days) {
      if (d <= day) continue;
      const c = this.crossOn(d, from, to);
      if (c) return { ...c, rateDate: d, approx: daysBetween(d, day) > 7 };
    }
    if (typed) {
      const v = (c: string) => (c === typed.base ? 1 : typed.rates[c]);
      const vf = v(from);
      const vt = v(to);
      if (vf && vt) return { rate: vf / vt, rateDate: day, source: "typed", approx: true };
      // One side typed in (as a value in the reporting currency), the other quoted by the ECB: go
      // through the reporting currency, e.g. EUR → USD (ECB) → RSD (typed "1 RSD = x USD").
      if (vt) {
        const leg = this.conversion(day, from, typed.base);
        if (leg && leg.source !== "typed") return { rate: leg.rate / vt, rateDate: leg.rateDate, source: "typed", approx: true };
      }
      if (vf) {
        const leg = this.conversion(day, typed.base, to);
        if (leg && leg.source !== "typed") return { rate: vf * leg.rate, rateDate: leg.rateDate, source: "typed", approx: true };
      }
    }
    return null;
  }
}

/** Converts to whole cents. */
export const convertAmount = (amount: number, rate: number) => Math.round(amount * rate * 100) / 100;

export class MissingRateError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
    readonly day: string,
  ) {
    super(
      `No exchange rate from ${from} to ${to} for ${day}. The European Central Bank does not quote one of them, or could not be reached: type rates for ${from} and ${to} under Stores & currency (exchange rates) (or connect an ad account in ${to}).`,
    );
  }
}

/** Converts one row's money fields; returns the converted row with the original amounts and the rate kept. */
export function convertRow<T extends { date: string }>(
  row: T,
  fields: { amount: keyof T; value?: keyof T },
  from: string,
  to: string,
  rates: DailyRates,
  typed?: TypedRates,
): T & { currency: string | null; originalSpend: number | null; originalValue: number | null; fxRate: number | null; fxDate: string | null; fxSource: string | null } {
  if (from === to) return { ...row, currency: null, originalSpend: null, originalValue: null, fxRate: null, fxDate: null, fxSource: null };
  const c = rates.conversion(row.date, from, to, typed);
  if (!c) throw new MissingRateError(from, to, row.date);
  const amount = Number(row[fields.amount] ?? 0);
  const value = fields.value ? (row[fields.value] as number | null | undefined) : undefined;
  return {
    ...row,
    [fields.amount]: convertAmount(amount, c.rate),
    ...(fields.value && value !== null && value !== undefined ? { [fields.value]: convertAmount(Number(value), c.rate) } : {}),
    currency: from,
    originalSpend: amount,
    originalValue: value ?? null,
    fxRate: Math.round(c.rate * 1e10) / 1e10,
    fxDate: c.rateDate,
    fxSource: c.source,
  };
}

/** Every day's rates from the ECB's history feed (eurofxref-hist-90d.xml). */
export function parseEcbHistory(xml: string): { day: string; perEur: Record<string, number> }[] {
  const out: { day: string; perEur: Record<string, number> }[] = [];
  const parts = xml.split(/<Cube\s+time=['"]/).slice(1);
  for (const part of parts) {
    const day = /^(\d{4}-\d{2}-\d{2})/.exec(part)?.[1];
    if (!day) continue;
    const perEur: Record<string, number> = {};
    for (const m of part.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) {
      const rate = Number(m[2]);
      if (Number.isFinite(rate) && rate > 0) perEur[m[1]!] = rate;
    }
    if (Object.keys(perEur).length) out.push({ day, perEur });
  }
  return out;
}
