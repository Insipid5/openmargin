/*
 * The attribution report: joins orders to pixel journeys, splits each order's revenue
 * and profit between its touchpoints under a model, and adds them up per channel and
 * per campaign. Pure; the loaders in src/lib/attribution/data.ts feed it.
 */
import type { AdChannel } from "@/lib/metrics/types";
import { CHANNEL_NAMES, SPEND_CHANNEL, type Channel } from "./channels";
import { allocateCents, MODELS, modelWeights, toCents, type Model } from "./models";
import { sessionise, touchpointsFor, type Session, type TouchEvent } from "./sessions";

export interface AttributionOrder {
  id: string;
  name: string;
  /** Epoch ms the order was placed (Shopify). */
  createdAt: number;
  /** Net sales of the order (after discounts, without tax), the same as the Orders page. */
  revenue: number;
  /** Contribution before ads: revenue − COGS − shipping and fulfilment − payment fee. */
  profit: number;
}

export interface PixelEventRow extends TouchEvent {
  visitor: string;
  client: string | null;
  orderId: string | null;
}

export interface Journey {
  orderId: string;
  /** When the pixel saw checkout_completed. */
  conversionAt: number;
  touchpoints: Session[];
  /** Revenue cents per touchpoint under each model. */
  revenueCents: Record<Model, number[]>;
  profitCents: Record<Model, number[]>;
}

/** Groups visitor ids and Shopify client ids that belong to the same browser (union-find). */
function identityGroups(events: readonly PixelEventRow[]): (e: PixelEventRow) => string {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const next = parent.get(c)!;
      parent.set(c, r);
      c = next;
    }
    return r;
  };
  const add = (x: string) => {
    if (!parent.has(x)) parent.set(x, x);
  };
  for (const e of events) {
    const v = `v:${e.visitor}`;
    add(v);
    if (e.client) {
      const c = `c:${e.client}`;
      add(c);
      const a = find(v),
        b = find(c);
      if (a !== b) parent.set(b, a);
    }
  }
  return (e) => find(`v:${e.visitor}`);
}

/**
 * The journey of every order the pixel saw being placed. Orders without a checkout_completed
 * event are left out (they are "not matched"). Conversion time is the pixel's, and touchpoints
 * are the sessions that started within `lookbackDays` before it.
 */
export function buildJourneys(orders: readonly AttributionOrder[], events: readonly PixelEventRow[], lookbackDays: number): Map<string, Journey> {
  const groupOf = identityGroups(events);
  const byGroup = new Map<string, PixelEventRow[]>();
  const conversions = new Map<string, PixelEventRow>();
  for (const e of events) {
    const g = groupOf(e);
    const list = byGroup.get(g) ?? [];
    list.push(e);
    byGroup.set(g, list);
    if (e.name === "checkout_completed" && e.orderId) {
      const prev = conversions.get(e.orderId);
      if (!prev || e.at < prev.at) conversions.set(e.orderId, e);
    }
  }
  const sessionsOf = new Map<string, Session[]>();
  const journeys = new Map<string, Journey>();
  for (const o of orders) {
    const conv = conversions.get(o.id);
    if (!conv) continue;
    const g = groupOf(conv);
    let sessions = sessionsOf.get(g);
    if (!sessions) {
      sessions = sessionise(byGroup.get(g) ?? []);
      sessionsOf.set(g, sessions);
    }
    const touchpoints = touchpointsFor(sessions, conv.at, lookbackDays);
    if (touchpoints.length === 0) continue;
    const channels = touchpoints.map((t) => t.channel);
    const revenueCents = {} as Record<Model, number[]>;
    const profitCents = {} as Record<Model, number[]>;
    for (const m of MODELS) {
      const w = modelWeights(m, channels);
      revenueCents[m] = allocateCents(toCents(o.revenue), w);
      profitCents[m] = allocateCents(toCents(o.profit), w);
    }
    journeys.set(o.id, { orderId: o.id, conversionAt: conv.at, touchpoints, revenueCents, profitCents });
  }
  return journeys;
}

export interface MetaCampaignSpend {
  id: string;
  name: string;
  spend: number;
  /** What Meta reports (its own attribution setting). */
  purchaseValue: number;
  purchases: number;
}

export interface AttributionRow {
  key: string;
  channel: Channel;
  channelName: string;
  /** utm_campaign as tagged (or the Meta campaign name it matched); null on channel rows. */
  campaign: string | null;
  /** Orders credited: fractional under linear and position-based. */
  orders: number;
  revenue: number;
  /** Contribution before ads credited to this row. */
  contribution: number;
  /** Ad spend of the channel or campaign in the range; null when it has none or none is known. */
  spend: number | null;
  roas: number | null;
  /** Contribution − spend. */
  profit: number | null;
}

export interface MetaCompareRow {
  campaignId: string | null;
  campaign: string;
  spend: number;
  metaRevenue: number;
  metaRoas: number | null;
  metaPurchases: number;
  pixelOrders: number;
  pixelRevenue: number;
  pixelRoas: number | null;
  pixelProfit: number | null;
}

export interface AttributionReport {
  model: Model;
  lookbackDays: number;
  orders: number;
  matchedOrders: number;
  revenue: number;
  matchedRevenue: number;
  channels: AttributionRow[];
  campaigns: AttributionRow[];
  meta: MetaCompareRow[];
  unmatched: { orders: number; revenue: number; contribution: number };
}

const cents = (c: number) => c / 100;
const ratio = (a: number, b: number | null) => (b && b > 0 ? a / b : null);
const norm = (s: string) => s.trim().toLowerCase();

/** Adds up `journeys` per channel and campaign under `model`, with spend and Meta's own numbers next to them. */
export function attributionReport(
  orders: readonly AttributionOrder[],
  journeys: ReadonlyMap<string, Journey>,
  model: Model,
  spend: { byChannel: Partial<Record<AdChannel, number>>; metaCampaigns: readonly MetaCampaignSpend[] },
  lookbackDays: number,
): AttributionReport {
  type Acc = { channel: Channel; campaign: string | null; orders: number; rev: number; con: number };
  const chan = new Map<Channel, Acc>();
  const camp = new Map<string, Acc>();
  let matched = 0,
    matchedRev = 0,
    allRev = 0,
    unOrders = 0,
    unRev = 0,
    unCon = 0;
  const metaById = new Map(spend.metaCampaigns.map((c) => [norm(c.id), c]));
  const metaByName = new Map(spend.metaCampaigns.map((c) => [norm(c.name), c]));
  const metaMatch = (utm: string | null) => (utm ? (metaById.get(norm(utm)) ?? metaByName.get(norm(utm))) : undefined);

  for (const o of orders) {
    const revC = toCents(o.revenue);
    allRev += revC;
    const j = journeys.get(o.id);
    if (!j) {
      unOrders += 1;
      unRev += revC;
      unCon += toCents(o.profit);
      continue;
    }
    matched += 1;
    matchedRev += revC;
    const w = modelWeights(model, j.touchpoints.map((t) => t.channel));
    j.touchpoints.forEach((t, i) => {
      const share = w[i]!;
      const rev = j.revenueCents[model][i]!;
      const con = j.profitCents[model][i]!;
      if (share === 0 && rev === 0 && con === 0) return;
      const c = chan.get(t.channel) ?? { channel: t.channel, campaign: null, orders: 0, rev: 0, con: 0 };
      c.orders += share;
      c.rev += rev;
      c.con += con;
      chan.set(t.channel, c);
      const m = t.channel === "meta" ? metaMatch(t.utmCampaign) : undefined;
      const label = m ? m.name : (t.utmCampaign ?? null);
      const key = `${t.channel}|${m ? `meta:${m.id}` : norm(t.utmCampaign ?? "")}`;
      const k = camp.get(key) ?? { channel: t.channel, campaign: label, orders: 0, rev: 0, con: 0 };
      k.orders += share;
      k.rev += rev;
      k.con += con;
      camp.set(key, k);
    });
  }

  // Order shares in hundredths, split with the largest-remainder method so the channel rows add up
  // to the matched orders exactly, and each channel's campaign rows to that channel's figure.
  const roundedOrders = new Map<Acc, number>();
  const spread = (accs: Acc[], totalHundredths: number) => {
    const live = accs.filter((a) => a.orders > 0);
    if (!live.length || totalHundredths <= 0) return;
    allocateCents(totalHundredths, live.map((a) => a.orders)).forEach((h, i) => roundedOrders.set(live[i]!, h / 100));
  };
  spread([...chan.values()], matched * 100);
  for (const c of chan.values()) {
    const target = Math.round((roundedOrders.get(c) ?? 0) * 100);
    spread([...camp.values()].filter((k) => k.channel === c.channel), target);
  }
  const ordersOf = (a: Acc) => roundedOrders.get(a) ?? Math.round(a.orders * 100) / 100;

  const row = (key: string, a: Acc, spent: number | null): AttributionRow => ({
    key,
    channel: a.channel,
    channelName: CHANNEL_NAMES[a.channel],
    campaign: a.campaign,
    orders: ordersOf(a),
    revenue: cents(a.rev),
    contribution: cents(a.con),
    spend: spent,
    roas: spent === null ? null : ratio(cents(a.rev), spent),
    profit: spent === null ? null : Math.round((cents(a.con) - spent) * 100) / 100,
  });

  const channelSpend = (c: Channel) => {
    const sc = SPEND_CHANNEL[c];
    const s = sc ? spend.byChannel[sc] : undefined;
    return s && s > 0 ? s : null;
  };
  const channels = [...chan.values()].map((a) => row(a.channel, a, channelSpend(a.channel)));
  // Paid channels with spend but no attributed orders still show, so their spend is not hidden.
  for (const [c, sc] of Object.entries(SPEND_CHANNEL) as [Channel, AdChannel][]) {
    if (!chan.has(c) && (spend.byChannel[sc] ?? 0) > 0) channels.push(row(c, { channel: c, campaign: null, orders: 0, rev: 0, con: 0 }, spend.byChannel[sc]!));
  }
  channels.sort((a, b) => b.revenue - a.revenue || (b.spend ?? 0) - (a.spend ?? 0));

  const campaigns = [...camp.entries()].map(([key, a]) => {
    const m = a.channel === "meta" && key.startsWith("meta|meta:") ? spend.metaCampaigns.find((c) => `meta|meta:${c.id}` === key) : undefined;
    return row(key, a, m ? m.spend : null);
  });
  campaigns.sort((a, b) => b.revenue - a.revenue);

  const meta: MetaCompareRow[] = spend.metaCampaigns
    .filter((c) => c.spend > 0 || c.purchaseValue > 0)
    .map((c) => {
      const a = camp.get(`meta|meta:${c.id}`);
      const rev = a ? cents(a.rev) : 0;
      return {
        campaignId: c.id,
        campaign: c.name,
        spend: c.spend,
        metaRevenue: c.purchaseValue,
        metaRoas: ratio(c.purchaseValue, c.spend),
        metaPurchases: c.purchases,
        pixelOrders: a ? ordersOf(a) : 0,
        pixelRevenue: rev,
        pixelRoas: ratio(rev, c.spend),
        pixelProfit: a ? Math.round((cents(a.con) - c.spend) * 100) / 100 : Math.round(-c.spend * 100) / 100,
      };
    });
  // Meta-tagged visits whose utm_campaign matches no campaign with spend in this range.
  let untagged: Acc | null = null;
  for (const [key, a] of camp) {
    if (a.channel !== "meta" || key.startsWith("meta|meta:")) continue;
    untagged ??= { channel: "meta", campaign: null, orders: 0, rev: 0, con: 0 };
    untagged.orders += a.orders;
    untagged.rev += a.rev;
    untagged.con += a.con;
  }
  meta.sort((a, b) => b.spend - a.spend);
  if (untagged) {
    meta.push({
      campaignId: null,
      campaign: "Meta visits without a matching campaign",
      spend: 0,
      metaRevenue: 0,
      metaRoas: null,
      metaPurchases: 0,
      pixelOrders: Math.round(untagged.orders * 100) / 100,
      pixelRevenue: cents(untagged.rev),
      pixelRoas: null,
      pixelProfit: null,
    });
  }

  return {
    model,
    lookbackDays,
    orders: orders.length,
    matchedOrders: matched,
    revenue: cents(allRev),
    matchedRevenue: cents(matchedRev),
    channels,
    campaigns,
    meta,
    unmatched: { orders: unOrders, revenue: cents(unRev), contribution: cents(unCon) },
  };
}
