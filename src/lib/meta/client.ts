import { META_API_VERSION } from "@/config/api-versions";
import { ApiError, backoffMs, sleep as defaultSleep, type FetchLike, type Sleep } from "@/lib/http";
import { parseInsightsPage, type ParsedInsight } from "./parse";

export const INSIGHT_FIELDS = [
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
  "spend",
  "impressions",
  "clicks",
  "actions",
  "action_values",
] as const;

/** Graph API error codes that mean "slow down". */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80004]);

/**
 * Every delivery status, so paused, archived and deleted ads still count. Without a
 * filter the Insights API can leave out objects that are no longer active.
 */
export const ALL_AD_STATUSES = [
  "ACTIVE",
  "PAUSED",
  "DELETED",
  "ARCHIVED",
  "PENDING_REVIEW",
  "DISAPPROVED",
  "PREAPPROVED",
  "PENDING_BILLING_INFO",
  "CAMPAIGN_PAUSED",
  "ADSET_PAUSED",
  "IN_PROCESS",
  "WITH_ISSUES",
] as const;

/** Start slowing down when any Business Use Case usage figure passes this percentage. */
const USAGE_SLOWDOWN_PCT = 75;

/**
 * Reads the `X-Business-Use-Case-Usage` header and returns how long to pause before
 * the next call: nothing below 75 % usage, then a growing pause, or Meta's own
 * `estimated_time_to_regain_access` (minutes) once access is restricted.
 */
export function usagePauseMs(header: string | null): number {
  if (!header) return 0;
  let parsed: Record<string, { call_count?: number; total_cputime?: number; total_time?: number; estimated_time_to_regain_access?: number }[]>;
  try {
    parsed = JSON.parse(header);
  } catch {
    return 0;
  }
  let pause = 0;
  for (const entries of Object.values(parsed)) {
    for (const u of entries ?? []) {
      const pct = Math.max(u.call_count ?? 0, u.total_cputime ?? 0, u.total_time ?? 0);
      if (u.estimated_time_to_regain_access) pause = Math.max(pause, u.estimated_time_to_regain_access * 60_000);
      else if (pct >= USAGE_SLOWDOWN_PCT) pause = Math.max(pause, Math.min(60_000, (pct - USAGE_SLOWDOWN_PCT + 1) * 2_000));
    }
  }
  return pause;
}

/** Message stored in the sync log for error 190; the sidebar looks for it to offer "Reconnect Meta". */
/** True for the sync-log message of a rejected token, including the wording of earlier versions. */
export const isMetaTokenError = (message: string | null | undefined) => Boolean(message?.startsWith("Meta rejected the access token"));

export const META_TOKEN_ERROR =
  "Meta rejected the access token (expired or revoked). Create a system-user token, which does not expire (Business Settings › Users › System users › Generate new token, with ads_read), and reconnect Meta.";

export interface MetaClientOptions {
  adAccountId: string;
  accessToken: string;
  fetch?: FetchLike;
  sleep?: Sleep;
  maxRetries?: number;
}

/** "123", "act_123" → "act_123" */
export function normalizeAdAccountId(input: string): string {
  const id = input.trim().replace(/^act_/, "");
  return `act_${id}`;
}

export class MetaClient {
  private readonly fetch: FetchLike;
  private readonly sleep: Sleep;
  private readonly maxRetries: number;
  private readonly account: string;

  constructor(private readonly opts: MetaClientOptions) {
    this.fetch = opts.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = opts.sleep ?? defaultSleep;
    this.maxRetries = opts.maxRetries ?? 5;
    this.account = normalizeAdAccountId(opts.adAccountId);
  }

  /**
   * Daily ad-level insights. `use_unified_attribution_setting=true` applies each ad
   * set's own attribution setting (usually 7-day click, 1-day view), which is what
   * Ads Manager shows; `filtering` includes ads in every status.
   */
  insightsUrl(since: string, until: string): string {
    const params = new URLSearchParams({
      level: "ad",
      fields: INSIGHT_FIELDS.join(","),
      time_range: JSON.stringify({ since, until }),
      time_increment: "1",
      use_unified_attribution_setting: "true",
      filtering: JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ALL_AD_STATUSES }]),
      limit: "500",
    });
    return `https://graph.facebook.com/${META_API_VERSION}/${this.account}/insights?${params}`;
  }

  private async get(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        // Token goes in a header so it never ends up in logged URLs or `paging.next`.
        res = await this.fetch(url, { headers: { Authorization: `Bearer ${this.opts.accessToken}` } });
      } catch (err) {
        if (attempt >= this.maxRetries) throw new ApiError(`Network error contacting Meta: ${String(err)}`);
        await this.sleep(backoffMs(attempt));
        continue;
      }
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string; code: number } };
      const pause = usagePauseMs(res.headers.get("x-business-use-case-usage"));
      if (res.ok && !json.error) {
        if (pause > 0) await this.sleep(pause);
        return json;
      }

      const code = json.error?.code ?? 0;
      const retryable = res.status >= 500 || res.status === 429 || RATE_LIMIT_CODES.has(code);
      if (retryable && attempt < this.maxRetries) {
        await this.sleep(Math.max(pause, backoffMs(attempt + (RATE_LIMIT_CODES.has(code) ? 3 : 0))));
        continue;
      }
      if (code === 190) throw new ApiError(META_TOKEN_ERROR, res.status);
      throw new ApiError(`Meta API error ${code}: ${json.error?.message ?? res.statusText}`, res.status, retryable);
    }
  }

  async accountInfo() {
    return (await this.get(
      `https://graph.facebook.com/${META_API_VERSION}/${this.account}?fields=name,currency,timezone_name`,
    )) as { name: string; currency: string; timezone_name: string };
  }

  /** Daily ad-level insights for [since, until] (YYYY-MM-DD), following `paging.next`. */
  async *insights(since: string, until: string): AsyncGenerator<ParsedInsight[]> {
    let url: string | null = this.insightsUrl(since, until);
    while (url) {
      const page = parseInsightsPage(await this.get(url));
      yield page.rows;
      url = page.next;
    }
  }
}
