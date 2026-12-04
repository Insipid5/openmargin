import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { adIngest } from "@/db/schema";
import { costSettings, listAlertRules, loadFacts, settingsFor, storeToday, syncHealth, variantsWithoutCost } from "@/lib/data";
import { addDays, dailySeries, summarize, type Summary } from "@/lib/metrics";
import { evaluateAlerts, fmtMoney, type TriggeredAlert } from "@/lib/notify/format";
import { prefsFor } from "@/lib/prefs";
import { currentStoreId } from "@/lib/stores";
import { monthProgress, pace, paceLine, requiredReturn, type Pace, type RequiredReturn } from "@/lib/today";

export interface TodayIssue {
  kind: string;
  message: string;
  href: string;
}

export interface TodayReport {
  currency: string;
  today: string;
  yesterday: string;
  goal: number | null;
  homePage: "overview" | "today";
  yesterdaySummary: Summary;
  todaySummary: Summary;
  /** Average net profit per day over the 7 days before yesterday; null without history. */
  avg7NetProfit: number | null;
  monthToDate: Summary;
  pace: Pace;
  /** Ad spend per day, averaged over the 7 days up to yesterday: the budget today is assumed to spend. */
  adBudget: number;
  fixedPerDay: number;
  /** This month's (else the last 7 days') share of revenue left after COGS, shipping and fees. */
  contributionRate: number | null;
  breakEven: RequiredReturn;
  goalReturn: RequiredReturn | null;
  /** At most three things that need the owner today, most urgent first. */
  issues: TodayIssue[];
  paceText: string | null;
}

/** Order in which problems are shown: broken data first, then money being lost. */
const PRIORITY: Record<string, number> = { sync_failing: 0, ads_silent: 1, roas_below_breakeven: 2, profit_below: 3, missing_cogs: 4, spend_spike: 5 };
const HREF: Record<string, string> = {
  sync_failing: "/connections",
  ads_silent: "/ad-spend",
  roas_below_breakeven: "/ads",
  profit_below: "/profit-change?range=7",
  missing_cogs: "/cogs",
  spend_spike: "/ads?range=7",
};

/** Everything the Today screen, its API and the digest's goal line show, for the current store. */
export async function loadToday(now = new Date()): Promise<TodayReport> {
  const storeId = await currentStoreId();
  const [s, prefs, today] = await Promise.all([settingsFor(storeId), prefsFor(storeId), storeToday()]);
  const yesterday = addDays(today, -1);
  const month = monthProgress(today);
  const weekStart = addDays(yesterday, -7);
  const from = month.monthStart < weekStart ? month.monthStart : weekStart;
  const facts = await loadFacts({ from, to: today });
  const costs = costSettings(s);
  const between = <T extends { day: string }>(xs: T[], a: string, b: string) => xs.filter((x) => x.day >= a && x.day <= b);
  const sum = (a: string, b: string, days: number) =>
    summarize(between(facts.orders, a, b), between(facts.refunds, a, b), between(facts.ads, a, b), costs, days);

  const yesterdaySummary = sum(yesterday, yesterday, 1);
  const todaySummary = sum(today, today, 1);
  const before = dailySeries(facts.orders, facts.refunds, facts.ads, costs, weekStart, addDays(yesterday, -1));
  const hasHistory = before.some((p) => p.orders > 0 || p.adSpend > 0);
  const avg7NetProfit = hasHistory ? before.reduce((n, p) => n + p.netProfit, 0) / before.length : null;
  const week = sum(addDays(yesterday, -6), yesterday, 7);
  const monthToDate = month.elapsedDays > 0 ? sum(month.monthStart, yesterday, month.elapsedDays) : sum(today, addDays(today, -1), 0);

  const p = pace({ goal: prefs.monthlyProfitGoal, monthToDate: monthToDate.netProfit, elapsedDays: month.elapsedDays, daysInMonth: month.daysInMonth });
  const contributionRate = monthToDate.netRevenue > 0 ? monthToDate.contributionRateBeforeAds : week.contributionRateBeforeAds;
  const adBudget = Math.round((week.adSpend / 7) * 100) / 100;
  const fixedPerDay = Math.round((week.fixedCosts / 7) * 100) / 100;
  const breakEven = requiredReturn({ profitNeeded: 0, contributionRate, adBudget, fixedPerDay });
  const goalReturn = p.neededPerDay === null ? null : requiredReturn({ profitNeeded: p.neededPerDay, contributionRate, adBudget, fixedPerDay });

  // Every alert kind is checked here, also ones switched off for the digest: this is the owner's to-do list.
  const [rules, syncs, missing, ingest] = await Promise.all([
    listAlertRules(),
    syncHealth(),
    variantsWithoutCost(7),
    (await getDb()).select().from(adIngest).where(eq(adIngest.storeId, storeId)),
  ]);
  const sold = missing.filter((m) => m.units > 0);
  const alerts: TriggeredAlert[] = evaluateAlerts(
    rules.map((r) => ({ ...r, enabled: true })),
    {
      currency: s.currency,
      day: yesterday,
      summary: yesterdaySummary,
      avg7AdSpend: hasHistory ? before.reduce((n, x) => n + x.adSpend, 0) / before.length : null,
      syncs: syncs.filter((x) => x.connected).map((x) => ({ ...x, lastSuccessAt: x.lastSyncedAt })),
      missingCogs: { count: sold.length, examples: sold.map((m) => m.name) },
      now,
    },
  );
  const issues: TodayIssue[] = alerts.map((a) => ({ kind: a.kind, message: a.message, href: HREF[a.kind] ?? "/data-health" }));
  const push = ingest[0];
  if (push?.lastPushAt && now.getTime() - push.lastPushAt.getTime() > 2 * 86_400_000) {
    issues.push({
      kind: "ads_silent",
      message: `The Google Ads Script has not sent spend since ${push.lastPushAt.toISOString().slice(0, 10)}. Check its schedule in Google Ads.`,
      href: HREF.ads_silent!,
    });
  }
  issues.sort((a, b) => (PRIORITY[a.kind] ?? 9) - (PRIORITY[b.kind] ?? 9));

  return {
    currency: s.currency,
    today,
    yesterday,
    goal: prefs.monthlyProfitGoal,
    homePage: prefs.homePage,
    yesterdaySummary,
    todaySummary,
    avg7NetProfit,
    monthToDate,
    pace: p,
    adBudget,
    fixedPerDay,
    contributionRate,
    breakEven,
    goalReturn,
    issues: issues.slice(0, 3),
    paceText: paceLine(p, (n) => fmtMoney(n, s.currency)),
  };
}
