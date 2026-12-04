import Link from "next/link";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { CostRuleHealth } from "@/components/cost-rule-health";
import { PixelWarnings } from "@/components/pixel-warnings";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { pixelHealth } from "@/lib/attribution/data";
import { pixelWarnings } from "@/lib/attribution/health";
import { requireViewer } from "@/lib/auth";
import { unmatchedCostOrders } from "@/lib/cost-rules-data";
import { loadFacts, requireStoreData, syncHealth, variantsWithoutCost } from "@/lib/data";
import { integer, money } from "@/lib/format";
import { reconcileDays, unmatchedSpend } from "@/lib/metrics";
import { rangeFromParams, type SearchParams } from "@/lib/range";
import { orderPath } from "@/lib/order-path";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { adIngest } from "@/db/schema";
import { currentStoreId } from "@/lib/stores";

export const metadata = { title: "Data health" };

const PROVIDER: Record<string, string> = { shopify: "Shopify", meta: "Meta Ads" };
const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const STALE_HOURS = 26;

export default async function DataHealthPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const range = await rangeFromParams(searchParams);
  const [facts, syncs, missing, pixel, costRules, storeId] = await Promise.all([loadFacts(range), syncHealth(), variantsWithoutCost(30), pixelHealth(), unmatchedCostOrders(range), currentStoreId()]);
  const [ingest] = await (await getDb()).select().from(adIngest).where(eq(adIngest.storeId, storeId));
  const pixelIssues = pixelWarnings(pixel);
  const c = facts.settings.currency;
  const reconcile = reconcileDays(facts.orders, facts.refunds);
  const meta = facts.ads.filter((a) => (a.channel ?? "meta") === "meta");
  const unmatched = unmatchedSpend(facts.orders, meta);
  const names = new Map(facts.orders.map((o) => [o.id, o.name]));
  // A server component renders once per request, so reading the clock here is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();

  return (
    <>
      <PageHeader
        title="Data health"
        description="What could make the numbers wrong: products without a cost, syncs that failed or went quiet, and days that do not reconcile with Shopify."
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div className="grid gap-4">
        <PixelWarnings warnings={pixelIssues} title="Pixel" />
        <CostRuleHealth report={costRules} />
        {ingest && (!ingest.lastPushAt || now - ingest.lastPushAt.getTime() > 2 * 86_400_000 || ingest.lastError) ? (
          <Panel data-testid="script-health">
            <PanelHeader
              title="Google Ads Script"
              description={
                !ingest.lastPushAt
                  ? "The script has not sent any spend yet. Google spend is missing until it runs: check that it is saved and scheduled daily."
                  : now - ingest.lastPushAt.getTime() > 2 * 86_400_000
                    ? `No spend from the script since ${dateTime.format(ingest.lastPushAt)}. Google spend after that is missing: check the script's schedule and its log in Google Ads.`
                    : `The last push was refused: ${ingest.lastError}`
              }
              actions={
                <Link href="/ad-spend#google-ads-script" className="text-[13px] font-medium text-profit hover:underline">
                  Open the script
                </Link>
              }
            />
          </Panel>
        ) : null}
        <Panel>
          <PanelHeader
            title="Syncs"
            description={`A source is stale when it has not synced for ${STALE_HOURS} hours. Failures are counted over the last 7 days.`}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-[13px]">
              <caption className="sr-only">Sync health</caption>
              <tbody>
                {syncs.map((s) => {
                  const stale = !s.lastSyncedAt || now - s.lastSyncedAt.getTime() > STALE_HOURS * 3_600_000;
                  const tone = s.lastStatus === "error" ? "danger" : stale ? "warning" : "success";
                  return (
                    <tr key={s.provider} className="rule-t align-top">
                      <th scope="row" className="w-40 px-5 py-2.5 text-left font-medium">
                        {PROVIDER[s.provider] ?? s.provider}
                      </th>
                      <td className="px-5 py-2.5">
                        <Badge tone={tone}>{s.lastStatus === "error" ? "Last sync failed" : stale ? "Stale" : "Up to date"}</Badge>
                        {s.lastError ? <p className="mt-1 text-xs text-loss">{s.lastError}</p> : null}
                        {s.warning ? <p className="mt-1 text-xs text-muted">{s.warning}</p> : null}
                      </td>
                      <td className="px-5 py-2.5 text-fg-2">Last synced {s.lastSyncedAt ? dateTime.format(s.lastSyncedAt) : "never"}</td>
                      <td className="px-5 py-2.5 text-right text-fg-2">
                        {s.failures7d} failed run{s.failures7d === 1 ? "" : "s"} in 7 days ·{" "}
                        <Link href="/sync" className="text-profit hover:underline">
                          Sync log
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {syncs.length === 0 ? (
                  <tr>
                    <td className="px-5 py-6 text-muted">Nothing connected yet.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Products without a cost"
            description="No unit cost in Shopify and no COGS ledger entry, so profit uses your default COGS %. Units are from the last 30 days."
            actions={
              <Link href="/cogs" className="text-[13px] font-medium text-profit hover:underline">
                Add costs
              </Link>
            }
          />
          {missing.length === 0 ? (
            <p className="border-t border-border px-5 py-6 text-[13px] text-muted">Every variant has a cost.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Variants without a cost</caption>
                <thead className="text-muted label">
                  <tr>
                    <th scope="col" className="px-5 py-2 text-left font-medium">
                      Variant
                    </th>
                    <th scope="col" className="px-5 py-2 text-left font-medium">
                      SKU
                    </th>
                    <th scope="col" className="px-5 py-2 text-right font-medium">
                      Units, 30 days
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {missing.map((m) => (
                    <tr key={m.variantId} className="rule-t">
                      <th scope="row" className="px-5 py-2 text-left font-medium">
                        {m.name}
                      </th>
                      <td className="px-5 py-2 text-fg-2">{m.sku ?? "—"}</td>
                      <td className="px-5 py-2 text-right num">{integer(m.units)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="Reconcile with Shopify"
            description="Days where our net revenue + tax (after refunds) differs from Shopify's own order totals (after refunds). Tips, duties and gift cards are counted by Shopify but are not revenue."
          />
          {reconcile.length === 0 ? (
            <p className="border-t border-border px-5 py-6 text-[13px] text-muted">Every day in this range matches Shopify to the cent.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Days that do not reconcile</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Day", "Net revenue + tax", "Shopify total", "Difference", "Orders with a difference"].map((h, i) => (
                      <th key={h} scope="col" className={`px-5 py-2 font-medium ${i === 0 || i === 4 ? "text-left" : "text-right"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reconcile.map((r) => (
                    <tr key={r.day} className="rule-t align-top">
                      <th scope="row" className="px-5 py-2 text-left font-medium">
                        {r.day}
                      </th>
                      <td className="px-5 py-2 text-right num">{money(r.ours, c, { cents: true })}</td>
                      <td className="px-5 py-2 text-right num">{money(r.shopify, c, { cents: true })}</td>
                      <td className="px-5 py-2 text-right font-medium num">{money(r.difference, c, { cents: true })}</td>
                      <td className="px-5 py-2">
                        {r.orderIds.slice(0, 6).map((id) => (
                          <Link key={id} href={orderPath(id)} className="mr-2 text-profit hover:underline">
                            {names.get(id) ?? id}
                          </Link>
                        ))}
                        {r.orderIds.length > 6 ? <span className="text-muted">+{r.orderIds.length - 6} more</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="Unmatched Meta spend"
            description="Days with Meta ad spend but no orders at all, usually order history that has not synced. MER and CAC look worse on those days."
          />
          {unmatched.length === 0 ? (
            <p className="border-t border-border px-5 py-6 text-[13px] text-muted">Every day with Meta spend in this range also has orders.</p>
          ) : (
            <ul className="border-t border-border text-[13px]">
              {unmatched.map((u) => (
                <li key={u.day} className="flex justify-between border-t border-border px-5 py-2 first:border-t-0">
                  <span>{u.day}</span>
                  <span className="num">{money(u.spend, c, { cents: true })}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
