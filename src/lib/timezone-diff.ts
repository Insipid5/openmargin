/**
 * Whether two time zones put day boundaries at different instants. Compared by their effective UTC
 * offsets (daylight saving included) over a window, never by name: Europe/Luxembourg and
 * Europe/Berlin are different names with the same offsets all year, so their days are the same.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Minutes ahead of UTC in `tz` at `at` (e.g. 60 for Europe/Berlin in winter, -300 for New York). */
export function offsetMinutes(tz: string, at: Date): number {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    formatters.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const local = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return Math.round((local - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

export interface DayBoundaryDiff {
  /** True when, at some point in the window, the two zones' days start at different instants. */
  differs: boolean;
  /** Largest gap between the two zones' day starts, in hours. */
  maxHours: number;
  /** Days of the window on which the day starts differ. */
  days: number;
}

/** Compares the zones hour by hour from `from` to `to` (default: the last 400 days, the sync window and more). */
export function dayBoundaryDiff(a: string, b: string, to = new Date(), from = new Date(to.getTime() - 400 * 86_400_000)): DayBoundaryDiff {
  if (a === b) return { differs: false, maxHours: 0, days: 0 };
  let maxMinutes = 0;
  const daysDiffering = new Set<number>();
  try {
    for (let t = Math.floor(from.getTime() / 3_600_000) * 3_600_000; t <= to.getTime(); t += 3_600_000) {
      const d = new Date(t);
      const gap = Math.abs(offsetMinutes(a, d) - offsetMinutes(b, d));
      if (gap) {
        maxMinutes = Math.max(maxMinutes, gap);
        daysDiffering.add(Math.floor(t / 86_400_000));
      }
    }
  } catch {
    // An unknown zone name: say they differ rather than hide it.
    return { differs: true, maxHours: 0, days: 0 };
  }
  return { differs: maxMinutes > 0, maxHours: maxMinutes / 60, days: daysDiffering.size };
}
