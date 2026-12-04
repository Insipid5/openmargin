import "server-only";
import { asc, eq, getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { brand } from "@/config/brand";
import { getDb } from "@/db";
import * as t from "@/db/schema";
import { DAILY_COLUMNS, dailyRows } from "@/lib/api/service";
import { toCsv } from "@/lib/csv";
import { addDays } from "@/lib/metrics/dates";
import { prefsFor } from "@/lib/prefs";
import { currentStore, currentStoreId } from "@/lib/stores";
import { settingsFor, storeToday } from "@/lib/data";
import { zip } from "@/lib/zip";

/**
 * Everything one store holds, as one ZIP: a CSV per table, the same data as one JSON file, and a
 * README. Credentials (Shopify and Meta tokens, digest destinations, API token hashes, the pixel and
 * ingest keys) are left out on purpose; settings are included without their encrypted fields.
 */
interface ExportTable {
  file: string;
  table: PgTable & { storeId: unknown };
  /** Columns left out (encrypted or internal). */
  omit?: string[];
  order?: string[];
}

/** Store tables in the export. Add a new store table here and it is exported. */
export const EXPORT_TABLES: ExportTable[] = [
  { file: "products", table: t.products as never, order: ["id"] },
  { file: "variants", table: t.variants as never, order: ["id"] },
  { file: "cogs_ledger", table: t.cogsLedger as never, order: ["variantId", "effectiveFrom"] },
  { file: "orders", table: t.orders as never, order: ["createdAt"] },
  { file: "order_lines", table: t.orderLines as never, order: ["orderId"] },
  { file: "refunds", table: t.refunds as never, order: ["createdAt"] },
  { file: "customers", table: t.customers as never, order: ["firstOrderAt"] },
  { file: "meta_ad_insights", table: t.adInsights as never, order: ["date"] },
  { file: "ad_spend", table: t.manualAdSpend as never, order: ["date", "channel"] },
  { file: "ad_campaign_spend", table: t.adCampaignSpend as never, order: ["date", "channel"] },
  { file: "alert_rules", table: t.alertRules as never },
  { file: "sync_runs", table: t.syncRuns as never, order: ["startedAt"] },
  { file: "import_batches", table: t.importBatches as never, omit: ["undo"], order: ["createdAt"] },
];

const SETTINGS_OMIT = new Set(["llmEncryptedKey", "pseudonymKey"]);

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

function cellValue(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (v !== null && typeof v === "object") return JSON.stringify(v);
  return v;
}

function tableCsv(rows: Record<string, unknown>[], columns: string[]): string {
  return toCsv([columns.map(snake), ...rows.map((r) => columns.map((c) => cellValue(r[c])))]);
}

/** Builds the export ZIP of the current store. Requires a viewer (every loader checks it). */
export async function buildFullExport(): Promise<{ fileName: string; data: Buffer }> {
  const storeId = await currentStoreId();
  const [store, s, prefs, today] = await Promise.all([currentStore(), settingsFor(storeId), prefsFor(storeId), storeToday()]);
  const db = await getDb();
  const files: { name: string; data: string }[] = [];
  const json: Record<string, unknown> = {
    format: `${brand.slug}-export`,
    version: 1,
    exportedAt: new Date().toISOString(),
    store: { id: store.id, name: store.name },
  };
  const settings = Object.fromEntries(Object.entries(s).filter(([k]) => !SETTINGS_OMIT.has(k)));
  json.settings = settings;
  json.preferences = { monthlyProfitGoal: prefs.monthlyProfitGoal, homePage: prefs.homePage };
  files.push({ name: "settings.json", data: JSON.stringify({ settings, preferences: json.preferences }, null, 2) });

  for (const x of EXPORT_TABLES) {
    const table = x.table as unknown as Record<string, unknown> & PgTable;
    const columns = Object.keys(getTableColumns(table)).filter((c) => !(x.omit ?? []).includes(c));
    const orderBy = (x.order ?? []).map((c) => asc(table[c] as never));
    const rows = (await db
      .select()
      .from(table)
      .where(eq(table.storeId as never, storeId))
      .orderBy(...orderBy)) as Record<string, unknown>[];
    const clean = rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])));
    files.push({ name: `${x.file}.csv`, data: tableCsv(clean, columns) });
    json[x.file] = clean;
  }

  // The daily P&L for the last two years as OpenMargin computes it, to compare after a move.
  const from = addDays(today, -730);
  const { rows } = await dailyRows({ from, to: today });
  files.push({ name: "daily_pnl.csv", data: toCsv([DAILY_COLUMNS.map(([, label]) => label), ...rows.map((r) => DAILY_COLUMNS.map(([key]) => r[key]))]) });
  json.dailyPnl = rows;

  files.push({ name: `${brand.slug}-export.json`, data: JSON.stringify(json) });
  files.push({
    name: "README.txt",
    data: [
      `${brand.name} export of "${store.name}" (store ${store.id}), ${new Date().toISOString()}.`,
      "",
      "One CSV per table, and the same data in one JSON file. Money is in the store currency",
      `(${s.currency}); dates are store days, times are UTC. Credentials, digest destinations and`,
      "API keys are not included.",
      "",
      "Bring the costs and spend back into any OpenMargin install with Import & export:",
      "  cogs_ledger.csv        -> Product costs (preset: OpenMargin COGS ledger export)",
      "  ad_spend.csv           -> Ad spend (preset: OpenMargin ad spend export)",
      "  ad_campaign_spend.csv  -> Ad spend, by campaign (same preset)",
      "Orders, refunds and Meta spend come back by connecting Shopify and Meta again.",
    ].join("\n"),
  });
  return { fileName: `${brand.slug}-export-${store.id}-${today}.zip`, data: zip(files) };
}
