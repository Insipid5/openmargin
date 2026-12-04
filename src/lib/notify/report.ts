import "server-only";
import { brand } from "@/config/brand";
import { costSettings, listAlertRules, loadFacts, loadLineFacts, storeToday, syncHealth, variantsWithoutCost } from "@/lib/data";
import { addDays, aggregateAds, dailySeries, productProfit, summarize, type DayKey } from "@/lib/metrics";
import { buildDigest, evaluateAlerts, type DigestInput, type TriggeredAlert } from "./format";

export interface DailyReport {
  day: DayKey;
  text: string;
  alerts: TriggeredAlert[];
  input: DigestInput;
}

/** Yesterday's digest and the alerts that fire for it. Reads data through the normal (session- or cron-checked) loaders. */
export async function buildDailyReport(day?: DayKey): Promise<DailyReport> {
  const today = await storeToday();
  const target = day ?? addDays(today, -1);
  const from = addDays(target, -7);
  const facts = await loadFacts({ from, to: target });
  const costs = costSettings(facts.settings);
  const onDay = <T extends { day: string }>(xs: T[]) => xs.filter((x) => x.day === target);
  const summary = summarize(onDay(facts.orders), onDay(facts.refunds), onDay(facts.ads), costs, { from: target, to: target });
  const before = dailySeries(facts.orders, facts.refunds, facts.ads, costs, from, addDays(target, -1));
  const hasHistory = before.some((p) => p.orders > 0 || p.adSpend > 0);
  const avg = (k: "netProfit" | "adSpend") => (hasHistory ? before.reduce((n, p) => n + p[k], 0) / before.length : null);

  const products = productProfit(await loadLineFacts({ from: target, to: target }));
  const campaigns = aggregateAds(onDay(facts.ads), "campaign", { netRevenue: summary.netRevenue, contributionRateBeforeAds: summary.contributionRateBeforeAds });
  const be = summary.breakEvenRoas;
  const losing = campaigns
    .filter((c) => c.spend > 0 && c.adjustedRoas !== null && (be === null || c.adjustedRoas < be))
    .sort((a, b) => (a.estimatedProfit ?? 0) - (b.estimatedProfit ?? 0))[0];

  const [rules, syncs, missing] = await Promise.all([listAlertRules(), syncHealth(), variantsWithoutCost(7)]);
  const sold = missing.filter((m) => m.units > 0);
  const alerts = evaluateAlerts(rules, {
    currency: facts.settings.currency,
    day: target,
    summary,
    avg7AdSpend: avg("adSpend"),
    syncs: syncs.filter((s) => s.connected).map((s) => ({ ...s, lastSuccessAt: s.lastSyncedAt })),
    missingCogs: { count: sold.length, examples: sold.map((m) => m.name) },
    now: new Date(),
  });

  const input: DigestInput = {
    appName: brand.name,
    currency: facts.settings.currency,
    day: target,
    summary,
    avg7NetProfit: avg("netProfit"),
    topProduct: products[0] ?? null,
    bottomProduct: products.length > 1 ? products[products.length - 1]! : null,
    losingCampaign: losing ? { name: losing.name, spend: losing.spend, estimatedProfit: losing.estimatedProfit } : null,
    alerts,
  };
  return { day: target, text: buildDigest(input), alerts, input };
}
