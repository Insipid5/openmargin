import "server-only";
import { loadSetup } from "@/lib/setup/data";
import { loadToday } from "@/lib/today-data";

/*
 * JSON for /api/v1/today and /api/v1/setup and their MCP tools. Read-only, through the same
 * token- or session-checked loaders as the pages. Money in the store currency, rounded to cents.
 */

const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

/** The Today screen: yesterday, today so far, the month against the goal and the return today's ads need. */
export async function todayReport() {
  const t = await loadToday();
  const y = t.yesterdaySummary;
  return {
    currency: t.currency,
    today: t.today,
    yesterday: {
      day: t.yesterday,
      orders: y.orders,
      netRevenue: r2(y.netRevenue),
      cogs: r2(y.cogs),
      shippingCost: r2(y.shippingCost),
      paymentFees: r2(y.paymentFees),
      adSpend: r2(y.adSpend),
      fixedCosts: r2(y.fixedCosts),
      netProfit: r2(y.netProfit),
      avg7NetProfit: r2(t.avg7NetProfit),
    },
    todaySoFar: { orders: t.todaySummary.orders, netRevenue: r2(t.todaySummary.netRevenue), netProfit: r2(t.todaySummary.netProfit) },
    month: {
      goal: t.pace.goal,
      monthToDate: t.pace.monthToDate,
      elapsedDays: t.pace.elapsedDays,
      remainingDays: t.pace.remainingDays,
      progress: t.pace.progress === null ? null : Math.round(t.pace.progress * 10_000) / 10_000,
      runRate: t.pace.runRate,
      neededPerDay: t.pace.neededPerDay,
      forecastGap: t.pace.forecastGap,
      status: t.pace.status,
      text: t.paceText,
    },
    adsToday: {
      adBudget: t.adBudget,
      fixedPerDay: t.fixedPerDay,
      contributionRate: t.contributionRate === null ? null : Math.round(t.contributionRate * 10_000) / 10_000,
      breakEvenMer: t.breakEven.mer,
      breakEvenRevenue: t.breakEven.revenue,
      goalMer: t.goalReturn?.mer ?? null,
      goalRevenue: t.goalReturn?.revenue ?? null,
    },
    issues: t.issues,
  };
}

/** The guided setup's checks and score, from what is stored (no live calls to Shopify or Meta). */
export async function setupReport() {
  const { steps, score, minutesLeft, next } = await loadSetup();
  return {
    score,
    minutesLeft,
    next,
    steps: steps.map((s) => ({
      id: s.id,
      title: s.title,
      optional: s.optional,
      status: s.status,
      checks: s.checks.map(({ id, label, status, detail, fix }) => ({ id, label, status, detail, fix: fix ?? null })),
    })),
  };
}
