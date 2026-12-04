/**
 * What the Import page can fill (targets and their fields) and the export formats it recognises
 * (presets). Client-safe. Presets marked beta are built from each vendor's documented column names,
 * not from a real exported file; the column mapper covers any difference.
 */
import type { ManualChannel } from "@/db/schema";

export type TargetId = "cogs" | "ad_spend" | "expenses";

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  kind: "text" | "money" | "number" | "day";
  /** Header names (any case and punctuation) that mean this field when no preset matches. */
  aliases: string[];
  hint?: string;
}

export interface TargetDef {
  id: TargetId;
  label: string;
  description: string;
  fields: FieldDef[];
}

export const TARGETS: Record<TargetId, TargetDef> = {
  cogs: {
    id: "cogs",
    label: "Product costs (COGS) and their history",
    description: "A unit cost per variant, matched by Shopify variant ID or SKU, from the date it applies (blank: all past orders).",
    fields: [
      { key: "variantId", label: "Variant ID", kind: "text", aliases: ["variant id", "variant_id", "shopify variant id", "variantid", "variant gid"] },
      { key: "sku", label: "SKU", kind: "text", aliases: ["sku", "variant sku", "product sku"] },
      {
        key: "unitCost",
        label: "Unit cost",
        kind: "money",
        required: true,
        aliases: ["unit cost", "unit_cost", "cost per item", "cost", "cogs", "product cost", "product_cost", "cogs price", "cogs_price", "cost price"],
      },
      {
        key: "effectiveFrom",
        label: "From date",
        kind: "day",
        aliases: ["effective from", "effective_from", "start date", "from", "valid from", "date"],
        hint: "Blank: the cost counts for every past order.",
      },
    ],
  },
  ad_spend: {
    id: "ad_spend",
    label: "Ad spend per day (any channel)",
    description: "Daily spend per channel, with campaigns when the file has them. Days in the file replace what is stored for that channel.",
    fields: [
      {
        key: "date",
        label: "Date",
        kind: "day",
        required: true,
        aliases: ["date", "day", "event date", "event_date", "by day", "stat time day", "time period", "timeperiod", "reporting starts"],
      },
      {
        key: "channel",
        label: "Channel",
        kind: "text",
        aliases: ["channel", "platform", "source", "network"],
        hint: "Or pick one channel for the whole file below.",
      },
      { key: "campaignId", label: "Campaign ID", kind: "text", aliases: ["campaign id", "campaign_id", "campaignid"] },
      { key: "campaign", label: "Campaign", kind: "text", aliases: ["campaign", "campaign name", "campaign_name", "campaignname"] },
      {
        key: "spend",
        label: "Spend",
        kind: "money",
        required: true,
        aliases: ["spend", "cost", "amount spent", "amount", "spend in account currency", "ad spend"],
      },
      { key: "clicks", label: "Clicks", kind: "number", aliases: ["clicks", "clicks all", "link clicks", "clicks destination", "pin clicks"] },
      { key: "impressions", label: "Impressions", kind: "number", aliases: ["impressions", "impr", "impr."] },
      {
        key: "conversions",
        label: "Conversions",
        kind: "number",
        aliases: ["conversions", "purchases", "conversions purchases", "total conversions", "results"],
      },
      {
        key: "conversionValue",
        label: "Conversion value",
        kind: "money",
        aliases: [
          "conversion value",
          "conversion_value",
          "conv value",
          "conversions value",
          "revenue",
          "purchase value",
          "total purchase value",
          "total complete payment",
          "complete payment value",
          "total conversions value",
        ],
      },
      { key: "currency", label: "Currency", kind: "text", aliases: ["currency", "currency code", "currencycode", "account currency"] },
    ],
  },
  expenses: {
    id: "expenses",
    label: "Expenses",
    description: "One-off or recurring costs (software, salaries, agency fees): a name, an amount and when it starts.",
    fields: [
      { key: "name", label: "Name", kind: "text", required: true, aliases: ["name", "title", "expense", "description", "expense name"] },
      { key: "amount", label: "Amount", kind: "money", required: true, aliases: ["amount", "cost", "value", "price"] },
      { key: "start", label: "Date or start", kind: "day", required: true, aliases: ["date", "start", "start date", "start_date", "from"] },
      { key: "end", label: "End", kind: "day", aliases: ["end", "end date", "end_date", "until", "to"] },
      {
        key: "recurrence",
        label: "Repeats",
        kind: "text",
        aliases: ["recurring", "recurrence", "frequency", "repeat", "repeats", "interval"],
        hint: "once, weekly, monthly or yearly (yes/true means monthly).",
      },
      { key: "kind", label: "Type", kind: "text", aliases: ["type", "kind", "cost type"], hint: "fixed, % of revenue or % of ad spend." },
      { key: "category", label: "Category", kind: "text", aliases: ["category", "group"] },
    ],
  },
};

export interface Preset {
  id: string;
  label: string;
  target: TargetId;
  /** Built from documented column names, not from a real export: check the preview. */
  beta: boolean;
  /** Where the format is documented. */
  source: string;
  /** Every header here must be in the file for the preset to be picked automatically. */
  signature: string[];
  /** Field → header names in this format, tried in order. */
  columns: Record<string, string[]>;
  /** Channel for every row (platform report files). */
  channel?: ManualChannel;
  note?: string;
}

export const PRESETS: Preset[] = [
  {
    id: "openmargin-cogs",
    label: "OpenMargin COGS ledger export",
    target: "cogs",
    beta: false,
    source: "docs/cogs-ledger.md",
    signature: ["variant_id", "effective_from", "unit_cost"],
    columns: { variantId: ["variant_id"], sku: ["sku"], effectiveFrom: ["effective_from"], unitCost: ["unit_cost"] },
  },
  {
    id: "openmargin-spend",
    label: "OpenMargin ad spend export",
    target: "ad_spend",
    beta: false,
    source: "docs/switch.md",
    signature: ["date", "channel", "spend"],
    columns: {
      date: ["date"],
      channel: ["channel"],
      campaignId: ["campaign_id"],
      campaign: ["campaign_name", "campaign"],
      spend: ["spend"],
      clicks: ["clicks"],
      impressions: ["impressions"],
      conversions: ["conversions"],
      conversionValue: ["conversion_value"],
    },
  },
  {
    id: "shopify-products",
    label: "Shopify product export (Cost per item)",
    target: "cogs",
    beta: true,
    source: "https://help.shopify.com/en/manual/products/import-export/using-csv",
    signature: ["cost per item"],
    columns: { sku: ["variant sku", "sku"], unitCost: ["cost per item"] },
    note: "Shopify's product export has no variant ID: rows are matched by SKU. Variants without a SKU are skipped and listed.",
  },
  {
    id: "triplewhale-ads",
    label: "Triple Whale ads table export",
    target: "ad_spend",
    beta: true,
    source: "https://triplewhale.readme.io/docs/ads-table",
    signature: ["event_date", "channel", "spend"],
    columns: {
      date: ["event_date"],
      channel: ["channel"],
      campaignId: ["campaign_id"],
      campaign: ["campaign_name"],
      spend: ["spend"],
      clicks: ["clicks"],
      impressions: ["impressions"],
      conversions: ["conversions"],
      conversionValue: ["conversion_value"],
      currency: ["currency"],
    },
    note: "Meta rows are skipped: Meta spend comes from the Meta connection.",
  },
  {
    id: "triplewhale-expenses",
    label: "Triple Whale custom expenses",
    target: "expenses",
    beta: true,
    source: "https://kb.triplewhale.com/en/articles/6119764-setting-up-your-expenses-in-triple-whale",
    signature: ["title", "cost", "start date"],
    columns: { name: ["title"], amount: ["cost"], start: ["start date"], end: ["end date"], recurrence: ["recurring"], kind: ["type"], category: ["category"] },
    note: "Triple Whale documents these fields in its app, not a file format: copy them into a sheet with these headers.",
  },
  {
    id: "lifetimely-costs",
    label: "Lifetimely product costs (SKU, product_cost)",
    target: "cogs",
    beta: true,
    source: "https://help.useamp.com/article/694-can-i-manually-import-my-product-costs-into-lifetimely",
    signature: ["sku", "product_cost"],
    columns: { sku: ["sku"], unitCost: ["product_cost"] },
    note: "Lifetimely's shipping_cost column is per order: the cost rules cover it, so it is not imported here.",
  },
  {
    id: "beprofit-costs",
    label: "BeProfit product costs (Bulk update file)",
    target: "cogs",
    beta: true,
    source: "https://help.runviably.com/beprofit/bulk-update-product-costs/cogs-beprofit-help-center",
    signature: ["cogs_price"],
    columns: { variantId: ["variant_id", "variant id"], sku: ["sku", "variant_sku"], unitCost: ["cogs_price"] },
    note: "handling_cost is per variant in BeProfit; add it to the cost rules instead.",
  },
  {
    id: "trueprofit-costs-v2",
    label: "TrueProfit COGS export (Version 2)",
    target: "cogs",
    beta: true,
    source: "https://helpdesk.trueprofit.io/en/articles/18487819-version-2-export-and-import-cogs-in-bulk-with-a-csv-file",
    signature: ["variant_id", "cost per unit"],
    columns: { variantId: ["variant_id"], unitCost: ["cost per unit"] },
    note: "One zone per file: export the Worldwide zone. Bundle rows and blank costs (keep the current cost) are skipped.",
  },
  {
    id: "trueprofit-costs",
    label: "TrueProfit COGS export (Version 1)",
    target: "cogs",
    beta: true,
    source: "https://helpdesk.trueprofit.io/en/collections/12820636-product-cost-cogs",
    signature: ["cogs", "handling fee"],
    columns: { variantId: ["variant id", "variant_id"], sku: ["sku", "variant sku"], unitCost: ["cogs"] },
    note: "TrueProfit exports one COGS zone at a time; export the Worldwide zone.",
  },
  {
    id: "google-ads-report",
    label: "Google Ads campaign report (download)",
    target: "ad_spend",
    beta: true,
    source: "https://support.google.com/google-ads/answer/2404176",
    signature: ["campaign", "cost", "day"],
    channel: "google",
    columns: {
      date: ["day", "date"],
      campaignId: ["campaign id"],
      campaign: ["campaign"],
      spend: ["cost"],
      clicks: ["clicks"],
      impressions: ["impr", "impressions"],
      conversions: ["conversions"],
      conversionValue: ["conv value", "conversion value", "all conv value"],
      currency: ["currency code", "currency"],
    },
    note: "Add the Day segment before you download. Total rows at the bottom are skipped.",
  },
  {
    id: "tiktok-ads-report",
    label: "TikTok Ads Manager report (CSV)",
    target: "ad_spend",
    beta: true,
    source: "https://ads.tiktok.com/help/article/create-manage-reports",
    signature: ["campaign name", "cost"],
    channel: "tiktok",
    columns: {
      date: ["by day", "date", "stat time day", "day"],
      campaignId: ["campaign id"],
      campaign: ["campaign name"],
      spend: ["cost", "total cost"],
      clicks: ["clicks destination", "clicks all", "clicks"],
      impressions: ["impressions"],
      conversions: ["conversions", "complete payment", "purchases"],
      conversionValue: ["total complete payment", "complete payment value", "total purchase value", "purchase value"],
      currency: ["currency"],
    },
    note: "Export as CSV (not XLSX) with a daily breakdown, or schedule the report by email and drop the file here.",
  },
  {
    id: "microsoft-ads-report",
    label: "Microsoft Advertising campaign report",
    target: "ad_spend",
    beta: true,
    source: "https://learn.microsoft.com/advertising/reporting-service/campaignperformancereportcolumn?view=bingads-13",
    signature: ["campaignname", "spend"],
    channel: "bing",
    columns: {
      date: ["timeperiod", "gregorian date", "day"],
      campaignId: ["campaignid"],
      campaign: ["campaignname"],
      spend: ["spend"],
      clicks: ["clicks"],
      impressions: ["impressions"],
      conversions: ["conversions"],
      conversionValue: ["revenue"],
      currency: ["currencycode"],
    },
  },
  {
    id: "pinterest-ads-report",
    label: "Pinterest Ads report",
    target: "ad_spend",
    beta: true,
    source: "https://help.pinterest.com/en/business/article/reporting-dashboard-overview",
    signature: ["campaign name", "spend in account currency"],
    channel: "pinterest",
    columns: {
      date: ["date"],
      campaignId: ["campaign id"],
      campaign: ["campaign name"],
      spend: ["spend in account currency"],
      clicks: ["pin clicks", "clicks"],
      impressions: ["impressions"],
      conversions: ["total conversions", "conversions"],
      conversionValue: ["total conversions value", "conversion value"],
    },
  },
];

export const presetById = (id: string | null | undefined) => PRESETS.find((p) => p.id === id) ?? null;
