/** Data-health warnings for the pixel. Pure, so the Attribution, Pixel and Data health pages agree. */
export interface PixelWarning {
  tone: "danger" | "warning";
  title: string;
  detail: string;
}

export const LOW_MATCH_RATE = 0.6;
export const QUIET_HOURS = 24;

export function pixelWarnings(input: {
  lastEventAt: Date | null;
  allowedOrigins: readonly string[];
  refused: readonly { origin: string; count: number }[];
  /** Share of orders placed since the first event that have a pixel journey; null when none. */
  matchRate?: number | null;
  eligibleOrders?: number;
  /** UTC day the daily event cap was reached, if recently. */
  dailyCapHit?: string | null;
  now?: Date;
}): PixelWarning[] {
  const now = input.now ?? new Date();
  const out: PixelWarning[] = [];
  // Before the pixel was ever installed, one gentle note is enough.
  if (input.allowedOrigins.length === 0 && (input.lastEventAt || input.refused.length)) {
    out.push({ tone: "danger", title: "No shop address allowed", detail: "Add your shop's address (and its myshopify.com address) on the Pixel page; until then every event is refused." });
  }
  for (const r of input.refused) {
    out.push({
      tone: "danger",
      title: `Events from ${r.origin} are refused`,
      detail: `${r.count} event${r.count === 1 ? "" : "s"} with your key came from an address that is not allowed. If it is your shop, allow it on the Pixel page.`,
    });
  }
  if (!input.lastEventAt) {
    out.push({ tone: "warning", title: "No pixel events received yet", detail: "Paste the snippet from the Pixel page into Shopify (Settings › Customer events), then open your shop in a browser and accept the cookie banner." });
  } else if (now.getTime() - input.lastEventAt.getTime() > QUIET_HOURS * 3_600_000) {
    out.push({
      tone: "danger",
      title: `No events in the last ${QUIET_HOURS} hours`,
      detail: "The pixel was disconnected or removed in Shopify, its key was rotated, or the shop's address changed. Check Settings › Customer events in Shopify.",
    });
  }
  if (input.dailyCapHit) {
    out.push({
      tone: "danger",
      title: `Daily event limit reached on ${input.dailyCapHit} (UTC)`,
      detail:
        "Further events that day were refused, so some journeys are missing. A shop this busy can raise PIXEL_DAILY_CAP; an unexpected spike may be fake events sent with your public key: rotate the key on the Pixel page.",
    });
  }
  if (input.matchRate !== null && input.matchRate !== undefined && (input.eligibleOrders ?? 0) >= 20 && input.matchRate < LOW_MATCH_RATE) {
    out.push({
      tone: "warning",
      title: `Low match rate: ${Math.round(input.matchRate * 100)} % of orders have a pixel journey`,
      detail:
        "Usual causes: visitors who decline analytics or marketing cookies (consent is respected), ad blockers, orders created outside the online store (POS, drafts, subscriptions), or a shop address missing from the allowed list. Unmatched orders are shown on their own line, never guessed.",
    });
  }
  return out;
}
