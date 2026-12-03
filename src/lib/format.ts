const cache = new Map<string, Intl.NumberFormat>();

function nf(key: string, make: () => Intl.NumberFormat) {
  let f = cache.get(key);
  if (!f) cache.set(key, (f = make()));
  return f;
}

/** $12,345 (no cents above 1,000) or $12.34. */
export function money(value: number | null | undefined, currency = "USD", opts: { cents?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const cents = opts.cents ?? Math.abs(value) < 1000;
  const formatted = nf(`m:${currency}:${cents}`, () =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    }),
  ).format(value);
  return formatted.replace("-", "−");
}

/** $1,600, $12.3K, $1.2M — for chart axes. Below 10,000 the full number reads better than "$1.6K". */
export function moneyCompact(value: number, currency = "USD"): string {
  if (Math.abs(value) < 10_000) return money(Math.round(value), currency, { cents: false }).replace("-", "−");
  return nf(`mc:${currency}`, () =>
    new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }),
  )
    .format(value)
    .replace("-", "−");
}

export function integer(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return nf("int", () => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })).format(value);
}

/** 0.123 → "12.3%" */
export function percent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

/** 3.214 → "3.21×" */
export function multiple(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}×`;
}

/** Signed relative change, "+12.3%" / "−4.0%". */
export function change(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value * 100).toFixed(1)}%`;
}

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** "2026-11-27" → "Nov 27" */
export function shortDay(day: string, withYear = false): string {
  return (withYear ? dayYearFmt : dayFmt).format(new Date(`${day}T00:00:00Z`));
}

/** "2026-11" → "Nov 2026" */
export function monthLabel(month: string): string {
  return monthFmt.format(new Date(`${month}-01T00:00:00Z`));
}

export function relativeTime(date: Date, now = new Date()): string {
  const s = Math.round((now.getTime() - date.getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

/** Receipt figure without a currency sign: 165183 → "165,183.00", −1434.5 → "−1,434.50". */
export function amount(value: number | null | undefined, opts: { cents?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const cents = opts.cents ?? true;
  if (Math.abs(value) < (cents ? 0.005 : 0.5)) value = 0;
  return nf(`a:${cents}`, () => new Intl.NumberFormat("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }))
    .format(value)
    .replace("-", "−");
}

/** "2026-11-03" → "NOV 03 2026" (receipt dates). */
export function receiptDay(day: string, withYear = true): string {
  const d = new Date(`${day}T00:00:00Z`);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase();
  return `${mon} ${String(d.getUTCDate()).padStart(2, "0")}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
}
