import type { TodayHeroProps } from "@/themes/slot-types";

/** The pace sentence every theme prints under the month figures (same words as the digest). */
export function paceStatus(m: TodayHeroProps["month"], fmt: (n: number) => string): string {
  switch (m.status) {
    case "no-goal":
      return "No monthly goal set.";
    case "reached":
      return "Goal reached.";
    case "early":
      return "First day of the month: no pace yet.";
    case "on-pace":
      return `On pace for ${fmt(m.runRate ?? 0)}.`;
    case "ahead":
      return `Ahead: on pace for ${fmt(m.runRate ?? 0)}.`;
    case "behind":
      return `Behind: on pace for ${fmt(m.runRate ?? 0)}.`;
  }
}

/** "vs 7-day average" as a signed amount, or null without history. */
export function vsAverage(netProfit: number, avg7: number | null): number | null {
  return avg7 === null ? null : Math.round((netProfit - avg7) * 100) / 100;
}
