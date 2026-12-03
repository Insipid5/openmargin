import { ConnectGuideToggle } from "@/components/connect-guide-toggle";
import { DisconnectButton, MetaForm, ShopifyForm } from "@/components/connect-forms";
import { MetaGuide, ShopifyGuide } from "@/components/connect-guide";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listConnections, listSyncRuns, ordersInOtherCurrency, savedCredentials, type SavedCredentials } from "@/lib/data";
import { relativeTime } from "@/lib/format";
import { getDb } from "@/db";
import { conversionNote, isMissingRateMessage } from "@/lib/fx-daily";
import { isMetaTokenError } from "@/lib/meta/client";
import { dayBoundaryDiff } from "@/lib/timezone-diff";
import { currentStoreId } from "@/lib/stores";
import Link from "next/link";
import { ReadOnlyNotice } from "@/components/demo-notice";

export const metadata = { title: "Connections" };

export default async function ConnectionsPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [conns, runs, settings, saved] = await Promise.all([listConnections(), listSyncRuns(20), getSettings(), demo ? ({} as SavedCredentials) : savedCredentials()]);
  const otherCurrency = demo ? [] : await ordersInOtherCurrency();
  const storeId = await currentStoreId();
  const byProvider = new Map(conns.map((c) => [c.provider, c]));
  const lastRun = (p: string) => runs.find((r) => r.provider === p);
  // The Meta currency note from the rates saved right now (no Meta request, no ECB fetch): it follows
  // typed-in and fetched rates at once, also while the Meta token is invalid and no sync can run.
  const metaConn = byProvider.get("meta");
  // Compared by effective UTC offsets over the sync window (daylight saving included), not by name.
  const tzDiff = metaConn?.timezone && metaConn.timezone !== settings.timezone ? dayBoundaryDiff(metaConn.timezone, settings.timezone) : null;
  const metaNote =
    !demo && metaConn?.currency && metaConn.currency !== settings.currency
      ? await conversionNote(await getDb(), metaConn.currency, settings.currency, undefined, { offline: true })
      : null;

  const sources = [
    {
      provider: "shopify" as const,
      name: "Shopify",
      what: "Orders, line items, discounts, refunds, shipping lines, payment gateways and product unit costs.",
      guide: <ShopifyGuide />,
      form: <ShopifyForm disabled={readOnly} saved={saved.shopify} />,
    },
    {
      provider: "meta" as const,
      name: "Meta Ads",
      what: "Daily spend, impressions, clicks, purchases and purchase value for every campaign, ad set and ad, in any status.",
      guide: <MetaGuide />,
      form: <MetaForm disabled={readOnly} saved={saved.meta} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Connections"
        description="Bring your own API keys. Tokens are encrypted with AES-256-GCM before they touch the database and never leave your server."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4 xl:grid-cols-2">
        {sources.map((s) => {
          const conn = byProvider.get(s.provider);
          const run = lastRun(s.provider);
          const connected = Boolean(conn) || (demo && Boolean(run));
          return (
            <Panel key={s.provider} className="flex flex-col">
              <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
                <div className="flex items-start gap-3">
                  <ProviderMark provider={s.provider} />
                  <div>
                    <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{s.name}</h2>
                    <p className="mt-0.5 max-w-[46ch] text-[13px] text-muted">{s.what}</p>
                  </div>
                </div>
                {connected ? (
                  <Badge tone={run?.status === "error" ? "danger" : "success"}>
                    <StatusDot tone={run?.status === "error" ? "danger" : "success"} />
                    {run?.status === "error" ? "Sync failing" : "Connected"}
                  </Badge>
                ) : (
                  <Badge className="whitespace-nowrap">Not connected</Badge>
                )}
              </div>

              {connected ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 text-[13px] sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted">Account</dt>
                    <dd className="mt-0.5 truncate font-medium">{conn?.account ?? "Demo data"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Last sync</dt>
                    <dd className="mt-0.5 font-medium">{run ? relativeTime(run.finishedAt ?? run.startedAt) : "Never"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Records in last run</dt>
                    <dd className="mt-0.5 font-medium num">{run?.records.toLocaleString("en-US") ?? "—"}</dd>
                  </div>
                  {conn?.currency ? (
                    <div>
                      <dt className="text-xs text-muted">{s.provider === "shopify" ? "Shop currency" : "Ad account currency"}</dt>
                      <dd className="mt-0.5 font-medium" data-currency={s.provider}>
                        {conn.currency}
                        {s.provider === "meta" && conn.currency !== settings.currency ? ` → converted to ${settings.currency}` : ""}
                      </dd>
                    </div>
                  ) : null}
                  {run?.status === "error" && !(s.provider === "meta" && metaNote && !metaNote.missing && isMissingRateMessage(run.message)) ? (
                    <p className="col-span-full rounded-lg bg-loss-soft px-3 py-2 text-xs text-loss" data-sync-error={s.provider}>
                      {run.message}
                      {s.provider === "meta" && isMetaTokenError(run.message) ? (
                        <a href="#guide-meta" className="mt-1 block font-medium underline underline-offset-2" data-token-guide>
                          How to create a system-user token that does not expire
                        </a>
                      ) : null}
                    </p>
                  ) : null}
                  {s.provider === "meta" && metaNote && !metaNote.missing && run?.status === "error" && isMissingRateMessage(run.message) ? (
                    <p className="col-span-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-fg-2" data-rate-resolved>
                      The last sync stopped for a missing exchange rate; a rate exists now, so the next sync converts the spend.
                    </p>
                  ) : null}
                  {s.provider === "meta" && metaNote ? (
                    metaNote.note ? (
                      <p className={`col-span-full rounded-lg px-3 py-2 text-xs ${metaNote.missing ? "bg-loss-soft text-loss" : "bg-surface-2 text-fg-2"}`} data-currency-note={metaNote.missing ? "missing" : "ok"}>
                        {metaNote.note}
                      </p>
                    ) : null
                  ) : conn?.warning ? (
                    <p className="col-span-full rounded-lg bg-loss-soft px-3 py-2 text-xs text-loss">{conn.warning}</p>
                  ) : null}
                  {s.provider === "shopify" ? <CurrencyNotes storeId={storeId} storeCurrency={settings.currency} shopifyCurrency={conn?.currency ?? null} other={otherCurrency} /> : null}
                  {s.provider === "meta" && conn?.timezone && tzDiff?.differs ? (
                    <p className="col-span-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-fg-2" data-timezone-note>
                      The ad account&rsquo;s days ({conn.timezone}) start {tzDiff.maxHours ? `up to ${tzDiff.maxHours} hours` : "at other times"} apart from the
                      store&rsquo;s ({settings.timezone}){tzDiff.days && tzDiff.days < 300 ? `, on ${tzDiff.days} days of the last year (daylight saving changes on other dates)` : ""}.
                      <span className="mt-1 block" data-timezone-impact>
                        What it means: Meta reports spend per ad-account day, so each day&rsquo;s ad spend covers a slightly different 24 hours than that
                        day&rsquo;s orders, and a few hours of spend can land on the neighbouring day. Daily profit and MER can wobble; totals over a week
                        or a month are off by at most those hours at each end. Nothing needs changing: keep the store&rsquo;s own time zone, which its
                        orders, payouts and taxes follow.
                      </span>
                    </p>
                  ) : null}
                </dl>
              ) : null}

              <div className="grid gap-4 border-t border-border px-5 py-4" id={`guide-${s.provider}`}>
                <ConnectGuideToggle hashId={`guide-${s.provider}`} label={demo ? `How to connect ${s.name}` : connected ? `Reconnect or change ${s.name} credentials` : `Set up ${s.name}`} defaultOpen={!connected || demo} draftForm={s.provider}>
                  <div className="grid gap-5 pt-3">
                    {s.guide}
                    {s.form}
                  </div>
                </ConnectGuideToggle>
                {conn ? (
                  <div className="flex justify-end">
                    <DisconnectButton provider={s.provider} disabled={readOnly} />
                  </div>
                ) : null}
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}

function ProviderMark({ provider }: { provider: "shopify" | "meta" }) {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-[13px] font-semibold text-fg"
    >
      {provider === "shopify" ? "S" : "M"}
    </span>
  );
}

/** Link to Stores & currency with this store's currency field filled in (nothing is saved by the link). */
function changeCurrencyHref(storeId: number, currency: string, fromShopify: boolean) {
  const q = new URLSearchParams({ store: String(storeId), currency });
  if (fromShopify) q.set("reason", "shopify");
  return `/stores?${q}#store-currency-${storeId}`;
}

/**
 * The store's reporting currency against what Shopify reports now and the currencies its orders are in.
 * Says which currency Shopify reports and links straight to the field that changes it.
 */
function CurrencyNotes({
  storeId,
  storeCurrency,
  shopifyCurrency,
  other,
}: {
  storeId: number;
  storeCurrency: string;
  shopifyCurrency: string | null;
  other: { currency: string; orders: number; last: Date | null }[];
}) {
  const shopifyDiffers = Boolean(shopifyCurrency && shopifyCurrency !== storeCurrency);
  const linkClass = "font-medium text-fg underline underline-offset-2";
  return (
    <>
      {shopifyDiffers ? (
        <p data-shopify-currency className="col-span-full rounded-lg bg-loss-soft px-3 py-2 text-xs text-loss">
          Shopify reports this shop in <b>{shopifyCurrency}</b> now; this store is set to <b>{storeCurrency}</b>.{" "}
          <Link href={changeCurrencyHref(storeId, shopifyCurrency!, true)} className={linkClass}>
            Change the store currency from {storeCurrency} to {shopifyCurrency}
          </Link>
          .
        </p>
      ) : null}
      {other.map((o) => {
        const isShopifyNow = o.currency === shopifyCurrency;
        const last = o.last ? ` (last on ${o.last.toISOString().slice(0, 10)})` : "";
        return (
          <p key={o.currency} data-other-currency className="col-span-full rounded-lg bg-loss-soft px-3 py-2 text-xs text-loss">
            {o.orders} order{o.orders === 1 ? " is" : "s are"} in {o.currency}
            {isShopifyNow ? ", the currency Shopify reports now" : ", the shop’s earlier currency"}
            {last}; the store reports in {storeCurrency}
            {shopifyDiffers && !isShopifyNow ? ` and Shopify reports ${shopifyCurrency} now` : ""}. Orders keep the currency they were placed in, so
            they are counted as recorded, not converted, and totals that include them mix two currencies.
            {!shopifyDiffers ? (
              <>
                {" "}
                <Link href={changeCurrencyHref(storeId, o.currency, isShopifyNow)} className={linkClass}>
                  Change the store currency from {storeCurrency} to {o.currency}
                </Link>
                {isShopifyNow ? "." : " if the shop sells in it again."}
              </>
            ) : null}
          </p>
        );
      })}
    </>
  );
}
