import { ratio } from "./core";
import type { AdChannel, AdFact } from "./types";

export type AdLevel = "campaign" | "adset" | "ad";

export interface CampaignRow {
  id: string;
  name: string;
  /** Ad platform; "meta" for synced rows. */
  channel: AdChannel;
  /** Parent campaign / ad set, for drill-down links and breadcrumbs. */
  parentId: string | null;
  parentName: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
  ctr: number | null;
  cpa: number | null;
  /** ROAS as reported by the ad platform (attributed purchase value / spend). */
  metaRoas: number | null;
  /**
   * Revenue-capped ROAS: Meta ROAS scaled down so that the purchase value of all
   * campaigns together never exceeds the store's real net revenue. The scale is
   * min(1, store net revenue / total Meta purchase value): a proportional share,
   * not attribution. When Meta claims less than the store took in, it equals Meta ROAS.
   */
  adjustedRoas: number | null;
  /** Capped revenue × contribution rate before ads − spend. */
  estimatedProfit: number | null;
}

export interface StoreContext {
  netRevenue: number;
  /** (net revenue − COGS − shipping − payment fees) / net revenue */
  contributionRateBeforeAds: number | null;
}

const KEYS: Record<AdLevel, { id: keyof AdFact; name: keyof AdFact; parentId: keyof AdFact | null; parent: keyof AdFact | null }> = {
  campaign: { id: "campaignId", name: "campaignName", parentId: null, parent: null },
  adset: { id: "adsetId", name: "adsetName", parentId: "campaignId", parent: "campaignName" },
  ad: { id: "adId", name: "adName", parentId: "adsetId", parent: "adsetName" },
};

/** Share of Meta-attributed purchase value kept after capping it at store revenue (≤ 1). */
export function revenueCap(netRevenue: number, metaPurchaseValue: number): number | null {
  if (metaPurchaseValue <= 0) return null;
  return Math.max(0, Math.min(1, netRevenue / metaPurchaseValue));
}

/** Aggregates daily ad rows to campaign, ad set or ad level. Sorted by spend. */
export function aggregateAds(rows: readonly AdFact[], level: AdLevel, store: StoreContext): CampaignRow[] {
  const keys = KEYS[level];
  const groups = new Map<string, CampaignRow>();
  let totalPurchaseValue = 0;

  for (const r of rows) {
    totalPurchaseValue += r.purchaseValue;
    const id = String(r[keys.id]);
    let g = groups.get(id);
    if (!g) {
      g = {
        id,
        name: String(r[keys.name]),
        channel: r.channel ?? "meta",
        parentId: keys.parentId ? String(r[keys.parentId]) : null,
        parentName: keys.parent ? String(r[keys.parent]) : null,
        spend: 0,
        impressions: 0,
        clicks: 0,
        purchases: 0,
        purchaseValue: 0,
        ctr: null,
        cpa: null,
        metaRoas: null,
        adjustedRoas: null,
        estimatedProfit: null,
      };
      groups.set(id, g);
    }
    g.spend += r.spend;
    g.impressions += r.impressions;
    g.clicks += r.clicks;
    g.purchases += r.purchases;
    g.purchaseValue += r.purchaseValue;
  }

  const scale = revenueCap(store.netRevenue, totalPurchaseValue);
  return [...groups.values()]
    .map((g) => {
      const adjustedRevenue = scale === null ? null : g.purchaseValue * scale;
      return {
        ...g,
        ctr: ratio(g.clicks, g.impressions),
        cpa: ratio(g.spend, g.purchases),
        metaRoas: ratio(g.purchaseValue, g.spend),
        adjustedRoas: adjustedRevenue === null ? null : ratio(adjustedRevenue, g.spend),
        estimatedProfit:
          adjustedRevenue === null || store.contributionRateBeforeAds === null
            ? null
            : adjustedRevenue * store.contributionRateBeforeAds - g.spend,
      };
    })
    .sort((a, b) => b.spend - a.spend);
}
