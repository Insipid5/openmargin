/**
 * Reading other tools' export files: delimiter and header-row detection, and amounts and dates
 * the way spreadsheets in different countries write them ("€ 4,80", "1.234,56", "03.12.2026").
 * Client-safe and pure: the Import page runs it in the browser for the preview, the server
 * runs the same code again before anything is written.
 */

export type Delimiter = "," | ";" | "\t";

/** The delimiter that splits the first lines into the most, equally sized, columns. Quoted text is ignored. */
export function detectDelimiter(text: string): Delimiter {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 12);
  let best: Delimiter = ",";
  let bestScore = -1;
  for (const d of [",", ";", "\t"] as Delimiter[]) {
    const counts = lines.map((l) => countOutsideQuotes(l, d));
    const max = Math.max(0, ...counts);
    if (max === 0) continue;
    // Lines with the most common count win; title lines above the header (Google Ads) count less.
    const mode = counts.filter((c) => c === max).length;
    const score = max * 10 + mode;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, d: string): number {
  let n = 0;
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === d && !quoted) n++;
  }
  return n;
}

/** RFC 4180 rows with one delimiter only (so "4,80" stays one cell in a semicolon file). */
export function parseDelimited(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Lower case, accents and punctuation folded to single spaces: "Conv. value" → "conv value". */
export function normHeader(h: string): string {
  return h
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The header row: the first of the first 10 rows that names at least two known columns.
 * Google Ads report downloads start with a title line and a date-range line before it.
 */
export function findHeaderRow(rows: readonly string[][], known: ReadonlySet<string>): number {
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const hits = rows[i]!.filter((c) => known.has(normHeader(c))).length;
    if (hits >= 2) return i;
  }
  return 0;
}

export interface Table {
  delimiter: Delimiter;
  headerRow: number;
  headers: string[];
  /** Data rows with their line number in the file (1-based). */
  rows: { line: number; cells: string[] }[];
}

export function readTable(text: string, known: ReadonlySet<string> = new Set()): Table {
  const delimiter = detectDelimiter(text);
  const all = parseDelimited(text, delimiter);
  const headerRow = findHeaderRow(all, known);
  const headers = (all[headerRow] ?? []).map((h) => h.trim());
  // Line numbers count only non-empty lines; close enough to point at a row in a spreadsheet.
  const rows = all.slice(headerRow + 1).map((cells, i) => ({ line: headerRow + i + 2, cells }));
  return { delimiter, headerRow, headers, rows };
}

/**
 * An amount as people write it: currency signs or codes, spaces, thousands separators, a decimal
 * comma, a minus or brackets for negatives. "€ 4,80" → 4.8, "1.234,56" → 1234.56, "1,234.56" →
 * 1234.56, "(12.00)" → −12. Null for an empty cell or "-"/"--"; NaN for anything else.
 */
export function parseAmount(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  let s = String(raw).trim();
  if (s === "" || /^[-–—]+$/.test(s)) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s
    .replace(/[\s  ']/g, "")
    .replace(/^[A-Za-z]{3}(?=[\d.,+-])|(?<=[\d.,])[A-Za-z]{3}$/g, "")
    .replace(/[^\d.,+\-−]/g, "");
  if (/^[−-]/.test(s)) {
    negative = !negative;
    s = s.slice(1);
  }
  s = s.replace(/^\+/, "");
  if (!/^[\d.,]+$/.test(s)) return Number.NaN;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // Both: the later one is the decimal separator.
    normalized = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    // "1,234" or "12,345,678" with groups of three: thousands. "4,80" or "4,8": decimal comma.
    normalized =
      parts.length > 2 || (parts.length === 2 && parts[1]!.length === 3 && parts[0]!.length <= 3 && parts[0] !== "0")
        ? s.replace(/,/g, "")
        : s.replace(",", ".");
  } else if (lastDot >= 0) {
    const parts = s.split(".");
    normalized = parts.length > 2 ? s.replace(/\./g, "") : s;
  } else normalized = s;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return Number.NaN;
  return negative ? -n : n;
}

export type DateOrder = "dmy" | "mdy";

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n: number) => String(n).padStart(2, "0");

function valid(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= last ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/**
 * A day as YYYY-MM-DD from ISO dates (also with a time), 2026/12/03, 03.12.2026, 03/12/2026 or
 * 12/03/2026 (by `order`), and "Dec 3, 2026" or "3 Dec 2026". Null when it is not a date.
 */
export function parseDay(raw: string | undefined | null, order: DateOrder = "dmy"): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\s.*)?$/.exec(s);
  if (m) {
    const a = +m[1]!;
    const b = +m[2]!;
    const y = +m[3]!;
    // A dot is always day.month (German, Swiss, Nordic); otherwise the file's order, unless a part is over 12.
    if (s.includes(".") || a > 12) return valid(y, b, a);
    if (b > 12) return valid(y, a, b);
    return order === "dmy" ? valid(y, b, a) : valid(y, a, b);
  }
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[1]!.slice(0, 3).toLowerCase()];
    return month ? valid(+m[3]!, month, +m[2]!) : null;
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2]!.slice(0, 3).toLowerCase()] !== undefined) return valid(+m[3]!, MONTHS[m[2]!.slice(0, 3).toLowerCase()]!, +m[1]!);
  return null;
}

/**
 * Whether a column of slash dates is day-first or month-first: a first part above 12 means
 * day-first, a second part above 12 month-first. "ambiguous" when every date fits both.
 */
export function detectDateOrder(values: readonly string[]): DateOrder | "ambiguous" {
  let dmy = false;
  let mdy = false;
  for (const v of values) {
    const m = /^(\d{1,2})\/(\d{1,2})\/\d{4}/.exec(v.trim());
    if (!m) continue;
    if (+m[1]! > 12) dmy = true;
    if (+m[2]! > 12) mdy = true;
  }
  if (dmy && !mdy) return "dmy";
  if (mdy && !dmy) return "mdy";
  return "ambiguous";
}
