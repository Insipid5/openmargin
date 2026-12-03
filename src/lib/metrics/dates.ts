import type { DayKey } from "./types";

const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Calendar day of `date` in `timeZone` as `YYYY-MM-DD`. */
export function toDayKey(date: Date, timeZone = "UTC"): DayKey {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timeZone, fmt);
  }
  return fmt.format(date);
}

function parse(day: DayKey): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function format(ms: number): DayKey {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: DayKey, n: number): DayKey {
  return format(parse(day) + n * DAY_MS);
}

/** Inclusive number of days between two keys. */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((parse(to) - parse(from)) / DAY_MS) + 1;
}

export function eachDay(from: DayKey, to: DayKey): DayKey[] {
  const out: DayKey[] = [];
  for (let t = parse(from), end = parse(to); t <= end; t += DAY_MS) out.push(format(t));
  return out;
}

export function isDayKey(value: unknown): value is DayKey {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parse(value));
}

export interface DateRange {
  from: DayKey;
  to: DayKey;
}

/** The same-length period immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const len = daysBetween(range.from, range.to);
  return { from: addDays(range.from, -len), to: addDays(range.from, -1) };
}

export const RANGE_PRESETS = [7, 30, 90] as const;

/**
 * Resolves `?range=30` or `?from=…&to=…` into a concrete range ending `today`.
 * Invalid input falls back to the last 30 days.
 */
export function resolveRange(
  params: { range?: string; from?: string; to?: string },
  today: DayKey,
): DateRange & { preset: number | null } {
  if (isDayKey(params.from) && isDayKey(params.to) && params.from <= params.to) {
    return { from: params.from, to: params.to > today ? today : params.to, preset: null };
  }
  const n = Number(params.range);
  const days = (RANGE_PRESETS as readonly number[]).includes(n) ? n : 30;
  return { from: addDays(today, -(days - 1)), to: today, preset: days };
}

export function monthKey(day: DayKey): string {
  return day.slice(0, 7);
}
