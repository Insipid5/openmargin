import { count, eq, max, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as t from "@/db/schema";
import { chunk } from "@/db/upsert";
import { generateApiToken } from "@/lib/api/tokens";
import { encrypt } from "@/lib/crypto";
import { appSecret } from "@/lib/env";
import { toDayKey } from "@/lib/metrics/dates";
import { describeChannel, type ChannelConfig } from "@/lib/notify/channels";
import { COFFEE_PROFILE, DEMO_TIMEZONE, generateDemoData, TEA_PROFILE, type DemoData } from "./generate";
import { demoShopHosts, generateDemoTouchpoints } from "./touchpoints";
import { generateIngestKey } from "@/lib/pixel/ingest";
import { generateAdIngestKey, hashAdIngestKey } from "@/lib/ads-ingest/ingest";

/** The coffee store's monthly net profit goal on the Today screen (its months run at about $22k). */
export const DEMO_GOAL = 25_000;

/** How the demo splits its Google and TikTok day totals into campaigns (shares add up to 1). */
const DEMO_CAMPAIGNS: Record<"google" | "tiktok", { id: string; name: string; share: number; cpc: number }[]> = {
  google: [
    { id: "20481001", name: "Search - Brand", share: 0.38, cpc: 0.62 },
    { id: "20481002", name: "Search - Grinders", share: 0.34, cpc: 1.45 },
    { id: "20481003", name: "Performance Max - All products", share: 0.28, cpc: 0.88 },
  ],
  tiktok: [
    { id: "1789001", name: "Spark - Morning ritual", share: 0.6, cpc: 0.41 },
    { id: "1789002", name: "Prospecting - Pour-over", share: 0.4, cpc: 0.55 },
  ],
};

/** Splits each Google and TikTok day of the demo into campaigns whose spend adds up to the day total exactly. */
export function demoCampaignDays(manual: DemoData["manualAdSpend"]) {
  return manual.flatMap((m) => {
    const list = DEMO_CAMPAIGNS[m.channel];
    let spendLeft = m.spend;
    let valueLeft = m.conversionValue;
    let convLeft = m.conversions;
    return list.map((c, i) => {
      const last = i === list.length - 1;
      const spend = last ? Math.round(spendLeft * 100) / 100 : Math.round(m.spend * c.share * 100) / 100;
      const value = last ? Math.round(valueLeft * 100) / 100 : Math.round(m.conversionValue * c.share * 100) / 100;
      const conversions = last ? convLeft : Math.round(m.conversions * c.share);
      spendLeft -= spend;
      valueLeft -= value;
      convLeft -= conversions;
      const clicks = Math.round(spend / c.cpc);
      return {
        date: m.date,
        channel: m.channel,
        campaignId: c.id,
        campaignName: c.name,
        spend,
        clicks,
        impressions: clicks * 31,
        conversions,
        conversionValue: value,
        source: m.channel === "google" ? ("script" as const) : ("file" as const),
      };
    });
  });
}

/** The demo's exchange rate for the All stores view: typed in, clearly labelled, not live. */
export const DEMO_EUR_USD = 1.08;

/** Example destinations for the digest page. They look real but go nowhere: the demo never sends. */
const DEMO_CHANNELS: ChannelConfig[] = [
  { kind: "slack", url: "https://hooks.slack.com/services/T0DEMO000/B0DEMO000/demoDemoDemoDemoDemo7Qx" },
  { kind: "telegram", botToken: "7000000000:AAdemo-demo-demo-demo-demo-demo-dem", chatId: "-1001234567890" },
  { kind: "email", to: ["owner@example.com"] },
];

/**
 * Replaces every store with the two demo stores, freshly generated and ending today:
 * store 1 the coffee store (USD), store 2 a small tea store (EUR, VAT included).
 * With `resetAccounts` the team accounts, sessions, invitations and audit log go too
 * (the e2e seed), so test runs start from the same state.
 */
export async function seedDemoData(db: Db, endDay = toDayKey(new Date(), DEMO_TIMEZONE), opts: { resetAccounts?: boolean } = {}) {
  const data = generateDemoData(endDay);
  const tea = generateDemoData(endDay, 20261203, TEA_PROFILE);
  const secret = appSecret();
  await db.transaction(async (tx) => {
    for (const table of [
      t.adCampaignSpend,
      t.adIngest,
      t.importBatches,
      t.storePrefs,
      t.pixelEvents,
      t.pixelSettings,
      t.orderLines,
      t.refunds,
      t.orders,
      t.customers,
      t.variants,
      t.products,
      t.adInsights,
      t.manualAdSpend,
      t.cogsLedger,
      t.costRules,
      t.expenses,
      t.orderCostOverrides,
      t.syncRuns,
      t.notificationChannels,
      t.notificationLog,
      t.alertRules,
      t.apiTokens,
      t.settings,
      t.connections,
    ]) {
      await tx.delete(table);
    }
    if (opts.resetAccounts) {
      for (const table of [t.sessions, t.userStores, t.invites, t.users, t.auditLog]) await tx.delete(table);
    }
    await tx.delete(t.stores);
    await tx.insert(t.stores).values([
      { id: 1, name: COFFEE_PROFILE.name },
      { id: 2, name: TEA_PROFILE.name },
    ]);
    await tx.execute(sql`select setval(pg_get_serial_sequence('stores', 'id'), 2, true)`);
    await tx
      .insert(t.instance)
      .values({ id: 1, reportingCurrency: "USD", fxRates: { EUR: DEMO_EUR_USD }, fxBase: "USD", fxSource: "manual", fxDate: endDay, fxAuto: false })
      .onConflictDoUpdate({
        target: t.instance.id,
        set: { reportingCurrency: "USD", fxRates: { EUR: DEMO_EUR_USD }, fxBase: "USD", fxSource: "manual", fxDate: endDay, fxAuto: false },
      });
    await insertStore(tx as unknown as Db, 1, data, { digestEnabled: true, digestHour: 7 });
    await insertStore(tx as unknown as Db, 2, tea, { digestEnabled: false, digestHour: 8 });
    await insertPixel(tx as unknown as Db, 1, data, COFFEE_PROFILE.name, endDay, 20261203);
    // v0.5: the Google days arrive by the Google Ads Script, the TikTok days from report files; a goal for Today.
    for (const rows of chunk(demoCampaignDays(data.manualAdSpend), 1000)) await tx.insert(t.adCampaignSpend).values(rows.map((r) => ({ ...r, storeId: 1 })));
    await tx.update(t.manualAdSpend).set({ note: "Google Ads Script" }).where(sql`${t.manualAdSpend.storeId} = 1 and ${t.manualAdSpend.channel} = 'google'`);
    await tx.update(t.manualAdSpend).set({ note: "Imported report" }).where(sql`${t.manualAdSpend.storeId} = 1 and ${t.manualAdSpend.channel} = 'tiktok'`);
    const adKey = generateAdIngestKey();
    const lastGoogle = data.manualAdSpend.filter((m) => m.channel === "google").length;
    await tx.insert(t.adIngest).values({
      storeId: 1,
      keyHash: hashAdIngestKey(adKey),
      encryptedKey: encrypt(adKey, secret),
      lastPushAt: new Date(Date.now() - 5 * 3_600_000),
      lastPushRows: Math.min(8, lastGoogle) * DEMO_CAMPAIGNS.google.length,
      lastPushAccount: "123-456-7890",
    });
    await tx.insert(t.storePrefs).values([
      { storeId: 1, monthlyProfitGoal: DEMO_GOAL, homePage: "overview", setup: { startedAt: new Date().toISOString() } },
      { storeId: 2, homePage: "overview", setup: { startedAt: new Date().toISOString(), skipped: ["pixel"] } },
    ]);
    await insertPixel(tx as unknown as Db, 2, tea, TEA_PROFILE.name, endDay, 20261204);
    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    await tx.insert(t.syncRuns).values([
      { storeId: 2, provider: "shopify", trigger: "demo", status: "success", startedAt: now, finishedAt: now, records: tea.orders.length, message: "Demo data generated" },
      { storeId: 2, provider: "meta", trigger: "demo", status: "success", startedAt: now, finishedAt: now, records: tea.adInsights.length, message: "Demo data generated" },
    ]);
    await tx.insert(t.syncRuns).values([
      {
        storeId: 1,
        provider: "meta",
        trigger: "cron",
        status: "error",
        startedAt: hoursAgo(27),
        finishedAt: hoursAgo(27),
        records: 0,
        message: "Meta API error 17: User request limit reached. The next sync continues from there.",
      },
      { storeId: 1, provider: "shopify", trigger: "demo", status: "success", startedAt: now, finishedAt: now, records: data.orders.length, message: "Demo data generated" },
      { storeId: 1, provider: "meta", trigger: "demo", status: "success", startedAt: now, finishedAt: now, records: data.adInsights.length, message: "Demo data generated" },
    ]);
    await tx.insert(t.notificationChannels).values(
      DEMO_CHANNELS.map((c) => ({ storeId: 1, kind: c.kind, display: describeChannel(c), encryptedConfig: encrypt(JSON.stringify(c), secret), enabled: true })),
    );
    await tx.insert(t.alertRules).values(
      [1, 2].flatMap((storeId) => [
        { storeId, kind: "profit_below" as const, enabled: true, threshold: storeId === 1 ? 500 : 50 },
        { storeId, kind: "roas_below_breakeven" as const, enabled: true, threshold: null },
        { storeId, kind: "spend_spike" as const, enabled: true, threshold: 50 },
        { storeId, kind: "sync_failing" as const, enabled: true, threshold: 24 },
        { storeId, kind: "missing_cogs" as const, enabled: true, threshold: null },
      ]),
    );
    const token = generateApiToken();
    await tx.insert(t.apiTokens).values({ storeId: 1, name: "Google Sheets (demo)", tokenHash: token.hash, prefix: token.prefix, lastUsedAt: hoursAgo(9) });
  });
  return { orders: data.orders.length + tea.orders.length, adRows: data.adInsights.length + tea.adInsights.length, endDay };
}

async function insertStore(tx: Db, storeId: number, data: DemoData, digest: { digestEnabled: boolean; digestHour: number }) {
  const s = <T extends object>(rows: T[]) => rows.map((r) => ({ ...r, storeId }));
  await tx.insert(t.settings).values({ id: storeId, ...data.settings, ...digest });
  await tx.insert(t.products).values(s(data.products));
  await tx.insert(t.variants).values(s(data.variants));
  for (const rows of chunk(data.customers, 1000)) await tx.insert(t.customers).values(s(rows));
  for (const rows of chunk(data.orders, 500)) await tx.insert(t.orders).values(s(rows));
  for (const rows of chunk(data.orderLines, 1000)) await tx.insert(t.orderLines).values(s(rows));
  for (const rows of chunk(data.refunds, 1000)) await tx.insert(t.refunds).values(s(rows));
  for (const rows of chunk(data.adInsights, 1000)) await tx.insert(t.adInsights).values(s(rows));
  if (data.manualAdSpend.length) for (const rows of chunk(data.manualAdSpend, 1000)) await tx.insert(t.manualAdSpend).values(s(rows));
  await tx.insert(t.cogsLedger).values(s(data.cogsLedger));
  if (data.costRules.length) await tx.insert(t.costRules).values(s(data.costRules));
  if (data.expenses.length) await tx.insert(t.expenses).values(s(data.expenses));
}

async function insertPixel(tx: Db, storeId: number, data: DemoData, name: string, endDay: string, seed: number) {
  const events = generateDemoTouchpoints(data, name, endDay, seed);
  const { host, myshopify } = demoShopHosts(name);
  const last = events.at(-1)?.at ?? null;
  await tx.insert(t.pixelSettings).values({
    storeId,
    ingestKey: generateIngestKey(),
    allowedOrigins: [`https://${host}`, `https://${myshopify}`],
    lookbackDays: 30,
    lastEventAt: last,
    createdAt: events[0]?.at ?? new Date(),
  });
  for (const rows of chunk(events, 1000)) await tx.insert(t.pixelEvents).values(rows.map((e) => ({ ...e, storeId, receivedAt: e.at })));
}

/** Seeds on first start, again on a new day so the demo always ends "today", and when an upgrade added demo tables. */
export async function ensureDemoData(db: Db) {
  const today = toDayKey(new Date(), DEMO_TIMEZONE);
  const [row] = await db.select({ last: max(t.adInsights.date) }).from(t.adInsights).where(eq(t.adInsights.storeId, 1));
  // Alert rules are only ever written by this seed (and the admin), so none means the demo predates v1.1;
  // a single store means it predates v0.3's second demo store.
  const [rules] = await db.select({ n: count() }).from(t.alertRules);
  const [stores] = await db.select({ n: count() }).from(t.stores);
  // No pixel settings: the demo predates v0.4's pixel attribution.
  const [pixel] = await db.select({ n: count() }).from(t.pixelSettings);
  // No cost rules: the demo predates v0.5's cost rules.
  const [costRules] = await db.select({ n: count() }).from(t.costRules);
  // No store preferences: the demo predates v0.5's Today screen and Google campaigns.
  const [prefs] = await db.select({ n: count() }).from(t.storePrefs);
  if (row?.last === today && (rules?.n ?? 0) > 0 && (stores?.n ?? 0) >= 2 && (pixel?.n ?? 0) > 0 && (costRules?.n ?? 0) > 0 && (prefs?.n ?? 0) > 0) return;
  const result = await seedDemoData(db, today);
  console.info(`[demo] generated ${result.orders} orders and ${result.adRows} ad rows ending ${result.endDay}`);
}
