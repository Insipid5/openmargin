/** Pure parsers for Meta Marketing API insights responses. */

interface ActionStat {
  action_type: string;
  value: string;
}

export interface InsightRow {
  date_start: string;
  date_stop: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string;
  adset_name: string;
  ad_id: string;
  ad_name: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: ActionStat[];
  action_values?: ActionStat[];
}

export interface ParsedInsight {
  date: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  adId: string;
  adName: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
}

/**
 * Purchase action types in order of preference. `omni_purchase` de-duplicates
 * pixel, app and offline purchases; the others are fallbacks for older setups.
 */
export const PURCHASE_ACTION_TYPES = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"] as const;

export function purchaseValue(stats: ActionStat[] | undefined): number {
  if (!stats) return 0;
  for (const type of PURCHASE_ACTION_TYPES) {
    const hit = stats.find((s) => s.action_type === type);
    if (hit) return Number(hit.value) || 0;
  }
  return 0;
}

export function parseInsight(row: InsightRow): ParsedInsight {
  return {
    date: row.date_start,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    adsetId: row.adset_id,
    adsetName: row.adset_name,
    adId: row.ad_id,
    adName: row.ad_name,
    spend: Number(row.spend ?? 0) || 0,
    impressions: Number(row.impressions ?? 0) || 0,
    clicks: Number(row.clicks ?? 0) || 0,
    purchases: purchaseValue(row.actions),
    purchaseValue: purchaseValue(row.action_values),
  };
}

export function parseInsightsPage(json: unknown): { rows: ParsedInsight[]; next: string | null } {
  const body = json as { data?: InsightRow[]; paging?: { next?: string } };
  if (!Array.isArray(body.data)) throw new Error("Meta insights response has no data array");
  return { rows: body.data.map(parseInsight), next: safeNextUrl(body.paging?.next) };
}

/**
 * The next-page link, only if it points at the Graph API over https. The access
 * token is sent with every page request, so it must never follow a link elsewhere.
 */
export function safeNextUrl(next: string | undefined | null): string | null {
  if (!next) return null;
  let url: URL;
  try {
    url = new URL(next);
  } catch {
    throw new Error("Meta returned an invalid paging link");
  }
  if (url.protocol !== "https:" || url.hostname !== "graph.facebook.com" || url.username || url.password || url.port) {
    throw new Error("Meta returned a paging link outside graph.facebook.com; refusing to follow it");
  }
  return url.toString();
}
