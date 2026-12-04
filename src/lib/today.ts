/**
 * Today screen maths: month-to-date against a monthly profit goal, a run-rate projection and the
 * return on ads a day needs. Pure functions, no I/O; the formulas are in docs/today.md.
 *
 * Days: `elapsedDays` are the finished days of the month counted in the month-to-date figure
 * (the 1st up to yesterday). Today is the first of the `remainingDays`.
 */
import type { DayKey } from "@/lib/metrics/types";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Number of days in the month of `day` (YYYY-MM-DD). */
export function daysInMonth(day: DayKey): number {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The month's first day and the finished days before `today` (0 on the 1st). */
export function monthProgress(today: DayKey): { monthStart: DayKey; elapsedDays: number; remainingDays: number; daysInMonth: number } {
  const total = daysInMonth(today);
  const elapsed = Number(today.slice(8, 10)) - 1;
  return { monthStart: `${today.slice(0, 7)}-01`, elapsedDays: elapsed, remainingDays: total - elapsed, daysInMonth: total };
}

export interface PaceInput {
  /** Monthly net profit goal; null when none is set. */
  goal: number | null;
  /** Net profit of the finished days of this month. */
  monthToDate: number;
  elapsedDays: number;
  daysInMonth: number;
}

export interface Pace {
  goal: number | null;
  monthToDate: number;
  elapsedDays: number;
  remainingDays: number;
  /** monthToDate ÷ elapsedDays × daysInMonth; null before the first day is finished. */
  runRate: number | null;
  /** Share of the goal reached so far (0.27 = 27 %); null without a positive goal. */
  progress: number | null;
  /** Share of the month gone (elapsedDays ÷ daysInMonth). */
  monthShare: number;
  /** (goal − monthToDate) ÷ remainingDays, never below 0; null without a goal. */
  neededPerDay: number | null;
  /** runRate − goal; null without a goal or a run rate. */
  forecastGap: number | null;
  status: "no-goal" | "reached" | "ahead" | "on-pace" | "behind" | "early";
}

/**
 * Pace against the goal. "on-pace": the run rate is within 2 % of the goal; "early": no finished day
 * yet (the 1st), so there is no run rate and nothing is divided by zero.
 */
export function pace(input: PaceInput): Pace {
  const { goal, monthToDate, elapsedDays, daysInMonth: total } = input;
  const remaining = Math.max(0, total - elapsedDays);
  const runRate = elapsedDays > 0 ? r2((monthToDate / elapsedDays) * total) : null;
  const base = { goal, monthToDate: r2(monthToDate), elapsedDays, remainingDays: remaining, runRate, monthShare: total > 0 ? elapsedDays / total : 0 };
  if (goal === null) return { ...base, progress: null, neededPerDay: null, forecastGap: null, status: "no-goal" };
  const progress = goal > 0 ? monthToDate / goal : null;
  const left = Math.max(0, goal - monthToDate);
  const neededPerDay = remaining > 0 ? r2(left / remaining) : left > 0 ? null : 0;
  const forecastGap = runRate === null ? null : r2(runRate - goal);
  let status: Pace["status"];
  if (monthToDate >= goal && goal > 0) status = "reached";
  else if (runRate === null) status = "early";
  else if (Math.abs(runRate - goal) <= Math.abs(goal) * 0.02) status = "on-pace";
  else status = runRate > goal ? "ahead" : "behind";
  return { ...base, progress, neededPerDay, forecastGap, status };
}

export interface ReturnInput {
  /** Net profit today has to make (the goal's neededPerDay, or 0 for break-even). */
  profitNeeded: number;
  /** What is left of each unit of revenue after COGS, shipping and fees (this month's), e.g. 0.42. */
  contributionRate: number | null;
  /** Ad spend planned for today (the last 7 days' daily average). */
  adBudget: number;
  /** Fixed costs that fall on one day. */
  fixedPerDay: number;
}

export interface RequiredReturn {
  /** Net revenue today needs: (profitNeeded + adBudget + fixedPerDay) ÷ contributionRate. */
  revenue: number | null;
  /** That revenue ÷ adBudget: the MER (blended ROAS) today's ads need. Null without ad spend. */
  mer: number | null;
}

/** Revenue and MER a day needs to make `profitNeeded` at a given ad budget. Null when no revenue can (margin at or below zero). */
export function requiredReturn(input: ReturnInput): RequiredReturn {
  const c = input.contributionRate;
  if (c === null || !(c > 0)) return { revenue: null, mer: null };
  const revenue = r2((Math.max(0, input.profitNeeded) + input.adBudget + input.fixedPerDay) / c);
  return { revenue, mer: input.adBudget > 0 ? Math.round((revenue / input.adBudget) * 100) / 100 : null };
}

/** Plain-language line for the digest and the page, e.g. "Month to date $4,000.00 of $15,000.00 (27%), on pace for $12,000.00". */
export function paceLine(p: Pace, fmt: (n: number) => string): string | null {
  if (p.goal === null) return null;
  const pct = p.progress === null ? "" : ` (${Math.round(p.progress * 100)}%)`;
  const head = `Month to date ${fmt(p.monthToDate)} of ${fmt(p.goal)}${pct}`;
  if (p.status === "reached") return `${head}: goal reached.`;
  if (p.status === "early") return `${head}. Need ${fmt(p.neededPerDay ?? 0)} a day.`;
  return `${head}, on pace for ${fmt(p.runRate ?? 0)}. Need ${fmt(p.neededPerDay ?? 0)} a day.`;
}
