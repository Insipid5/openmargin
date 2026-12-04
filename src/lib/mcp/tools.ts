import "server-only";
import { apiRange, attributionApi, campaignsReport, dailyPnl, inStore, orderJourneyApi, productsReport, profitChange, profitSummary, storesReport } from "@/lib/api/service";
import { MODELS } from "@/lib/attribution/models";
import { costRulesApi, pnlApi, pnlMonth } from "@/lib/api/cost-rules";
import { setupReport, todayReport } from "@/lib/api/v05";
import type { JsonSchema, McpTool } from "./protocol";

const RANGE_PROPS = {
  range: { type: "string", enum: ["7", "30", "90"], description: "Last 7, 30 or 90 days ending today (store timezone). Default 30." },
  from: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Start day YYYY-MM-DD (use with to instead of range)." },
  to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "End day YYYY-MM-DD, inclusive." },
  store: { type: "integer", minimum: 1, description: "Store id from list_stores. Default: the token's store, else the first store it can read." },
};

const rangeSchema = (extra: Record<string, unknown> = {}): JsonSchema => ({ type: "object", properties: { ...RANGE_PROPS, ...extra }, additionalProperties: false });

const pick = (args: Record<string, unknown>) => ({ range: args.range, from: args.from, to: args.to });

/** The read-only tools the MCP server exposes. Each returns the same JSON as the matching /api/v1 endpoint. */
export const MCP_TOOLS: McpTool[] = [
  {
    name: "list_stores",
    title: "Stores",
    description: "The stores this token can read, with their currency and timezone, and which one the other tools use when no store is given.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async () => storesReport(),
  },
  {
    name: "get_profit_summary",
    title: "Profit summary",
    description:
      "Store P&L for a date range and the same-length period before it: net revenue, COGS, shipping, payment fees, ad spend, fixed costs, net profit, MER, break-even MER, CAC. Money in the store currency.",
    inputSchema: rangeSchema(),
    handler: async (args) => inStore(args.store, async () => profitSummary(await apiRange(pick(args)))),
  },
  {
    name: "get_daily_pnl",
    title: "Daily P&L",
    description: "One row per day with every cost line from gross sales to net profit.",
    inputSchema: rangeSchema(),
    handler: async (args) => inStore(args.store, async () => dailyPnl(await apiRange(pick(args)))),
  },
  {
    name: "get_products",
    title: "Profit by product",
    description:
      "Products and variants with units, net sales, refunds, COGS, gross profit, margin, and per-product break-even ROAS and max CPA (from the product's own margin after COGS, shipping and fees).",
    inputSchema: rangeSchema({ limit: { type: "integer", minimum: 1, maximum: 100, description: "Most profitable first. Default 25." } }),
    handler: async (args) =>
      inStore(args.store, async () => productsReport(await apiRange(pick(args)), typeof args.limit === "number" ? Math.min(100, Math.max(1, Math.floor(args.limit))) : 25)),
  },
  {
    name: "get_campaigns",
    title: "Ad campaigns",
    description:
      "Ad spend and results per campaign, ad set or ad, for Meta and manually entered channels, with platform ROAS, ROAS capped at real store revenue, estimated profit and whether each is below break-even.",
    inputSchema: rangeSchema({
      level: { type: "string", enum: ["campaign", "adset", "ad"], description: "Default campaign." },
      channel: { type: "string", enum: ["all", "meta", "google", "tiktok", "bing", "pinterest", "other"], description: "Default all." },
    }),
    handler: async (args) =>
      inStore(args.store, async () =>
        campaignsReport(await apiRange(pick(args)), { level: args.level as "campaign" | undefined, channel: args.channel as "all" | undefined }),
      ),
  },
  {
    name: "explain_profit_change",
    title: "Why profit changed",
    description:
      "Splits the change in net profit between the range and the period before it into orders (volume), revenue per order, refunds, COGS, shipping, fees, ad spend and fixed costs. The effects add up exactly to the change. Use these numbers rather than estimating.",
    inputSchema: rangeSchema(),
    handler: async (args) => inStore(args.store, async () => profitChange(await apiRange(pick(args)))),
  },
  {
    name: "get_attribution",
    title: "Pixel attribution",
    description:
      "Orders, revenue, spend, ROAS and profit per marketing channel and per campaign, from the store's own Shopify pixel (UTM tags, ad click ids, referrers joined to orders), under one attribution model, with Meta-reported revenue next to the pixel's for each Meta campaign. Revenue shares add up exactly to each matched order; unmatched orders are reported separately.",
    inputSchema: rangeSchema({
      model: { type: "string", enum: [...MODELS], description: "Attribution model. Default last_non_direct." },
      lookback: { type: "integer", minimum: 1, maximum: 90, description: "Lookback window in days. Default: the store's setting (30)." },
    }),
    handler: async (args) => inStore(args.store, async () => attributionApi(await apiRange(pick(args)), { model: args.model, lookback: args.lookback })),
  },
  {
    name: "get_order_journey",
    title: "Customer journey of an order",
    description: "The visits the pixel saw before one order (time, channel, UTM tags, referrer, landing page) and the revenue credit each attribution model gives every visit.",
    inputSchema: {
      type: "object",
      properties: {
        order: { type: "string", description: "Shopify order id (6101001 or gid://shopify/Order/6101001) or order name (#1001)." },
        store: RANGE_PROPS.store,
      },
      required: ["order"],
      additionalProperties: false,
    },
    handler: async (args) => inStore(args.store, async () => orderJourneyApi(args.order)),
  },
  {
    name: "get_cost_rules",
    title: "Cost rules",
    description:
      "The store's cost rules (shipping by country, weight band and carrier; packaging; pick fee per item; payment fee per gateway; sales-channel commission), its dated expenses (one-off, recurring, % of ad spend, % of revenue), the precedence used, and how many orders of the last 30 days no rule matched.",
    inputSchema: { type: "object", properties: { store: RANGE_PROPS.store }, additionalProperties: false },
    handler: async (args) => inStore(args.store, async () => costRulesApi()),
  },
  {
    name: "get_monthly_pnl",
    title: "Monthly P&L",
    description:
      "One calendar month's P&L, line by line (revenue, COGS, shipping, packaging, pick fees, payment and channel fees, ad spend per channel, each expense, net profit) plus tax collected and refunded per ship-to country. Same formulas as the dashboard.",
    inputSchema: {
      type: "object",
      properties: { month: { type: "string", pattern: "^\\d{4}-\\d{2}$", description: "YYYY-MM. Default: the last complete month." }, store: RANGE_PROPS.store },
      additionalProperties: false,
    },
    handler: async (args) => inStore(args.store, async () => pnlApi(await pnlMonth(args.month))),
  },
  {
    name: "get_today",
    title: "Today",
    description:
      "The owner's one screen: yesterday's net profit with every cost line and the 7-day average, today so far, month to date against the monthly profit goal (run-rate forecast, profit needed per remaining day), the MER today's ads need to break even and to stay on the goal's pace, and at most three issues that need the owner. Use these numbers rather than estimating.",
    inputSchema: { type: "object", properties: { store: RANGE_PROPS.store }, additionalProperties: false },
    handler: async (args) => inStore(args.store, async () => todayReport()),
  },
  {
    name: "get_setup_status",
    title: "Setup checks",
    description:
      "The guided setup's checks per step (store, Shopify, costs, Meta, pixel, digest): pass, warn, fail or to do, what was found and what to do, with a progress score.",
    inputSchema: { type: "object", properties: { store: RANGE_PROPS.store }, additionalProperties: false },
    handler: async (args) => inStore(args.store, async () => setupReport()),
  },
];
