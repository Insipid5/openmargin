import { StepList } from "@/components/ui/steps";
import { allowPixelOriginAction, rotatePixelKeyAction } from "@/app/pixel-actions";
import { ActionButton } from "@/components/action-button";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PixelSettingsForm, PixelSnippet } from "@/components/pixel-forms";
import { PixelWarnings } from "@/components/pixel-warnings";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { getPixelSettings, pixelHealth } from "@/lib/attribution/data";
import { pixelWarnings, QUIET_HOURS } from "@/lib/attribution/health";
import { integer, relativeTime } from "@/lib/format";
import { requestOrigin } from "@/lib/origin";
import { pixelSnippet } from "@/lib/pixel/snippet";
import { PIXEL_EVENTS } from "@/db/schema";
import { currentStore } from "@/lib/stores";

export const metadata = { title: "Pixel" };

const EVENT_NAMES: Record<string, string> = {
  page_viewed: "Page viewed",
  product_viewed: "Product viewed",
  product_added_to_cart: "Added to cart",
  checkout_started: "Checkout started",
  checkout_completed: "Checkout completed",
};

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function PixelPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [cfg, health, origin, store] = await Promise.all([getPixelSettings(), pixelHealth(), requestOrigin(), currentStore()]);
  const code = pixelSnippet({ endpoint: origin, key: cfg.ingestKey, storeName: store.name });
  const warnings = pixelWarnings(health);
  const now = new Date();
  const live = health.lastEventAt && now.getTime() - health.lastEventAt.getTime() < QUIET_HOURS * 3_600_000;

  return (
    <>
      <PageHeader
        title="Pixel"
        description="A Shopify custom pixel that records visits, UTM tags and ad click ids on your shop and sends them here, so Attribution can tie each order to the channels that led to it."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel data-testid="install-check">
          <PanelHeader
            title="Install check"
            description="Open your shop in a private window, accept the cookie banner if one shows, view a product, then reload this page."
            actions={
              <Badge tone={live ? "success" : health.lastEventAt ? "danger" : "warning"}>
                <StatusDot tone={live ? "success" : health.lastEventAt ? "danger" : "warning"} />
                {live ? "Receiving events" : health.lastEventAt ? "Quiet" : "Waiting for the first event"}
              </Badge>
            }
          />
          <dl className="grid border-t border-border text-[13px] sm:grid-cols-2">
            <div className="flex justify-between gap-3 px-5 py-2.5">
              <dt className="text-muted">Last event received</dt>
              <dd className="text-right num" data-testid="last-event">
                {health.lastEventAt ? `${relativeTime(health.lastEventAt, now)} · ${dateTime.format(health.lastEventAt)}` : "never"}
              </dd>
            </div>
            <div className="flex justify-between gap-3 px-5 py-2.5 sm:border-l sm:border-border">
              <dt className="text-muted">Events in the last 24 hours</dt>
              <dd className="text-right num">{integer(health.total24h)}</dd>
            </div>
          </dl>
          <ul className="grid border-t border-border text-[13px] sm:grid-cols-5">
            {PIXEL_EVENTS.map((e) => (
              <li key={e} className="flex justify-between gap-2 border-t border-border px-5 py-2 first:border-t-0 sm:block sm:border-t-0 sm:border-l sm:first:border-l-0">
                <span className="text-muted sm:block sm:text-xs">{EVENT_NAMES[e]}</span>
                <span className="num">{integer(health.last24h[e] ?? 0)}</span>
              </li>
            ))}
          </ul>
          {health.refused.length ? (
            <ul className="border-t border-border text-[13px]">
              {health.refused.map((r) => (
                <li key={r.origin} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
                  <span>
                    Refused <span className="font-medium">{r.origin}</span>: {r.count} event{r.count === 1 ? "" : "s"}, last {relativeTime(r.lastAt, now)}
                  </span>
                  <ActionButton action={allowPixelOriginAction.bind(null, r.origin)} disabled={readOnly}>
                    Allow this address
                  </ActionButton>
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>

        <PixelWarnings warnings={warnings} setupLink={false} />

        <Panel>
          <PanelHeader title="1. Add the custom pixel in Shopify" description="Made for this store: it carries its own write-only key and sends to this OpenMargin." />
          <StepList
            className="gap-1.5 border-t border-border py-3 pr-5 pl-5 text-[13px] text-fg-2 [&>li]:min-w-0"
            items={[
              <>Shopify admin ›{" "}
              <a href="https://admin.shopify.com/settings/customer_events" target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline underline-offset-2">
                Settings › Customer events
              </a>{" "}
              › <b className="text-fg">Add custom pixel</b>. Name it OpenMargin.</>,
              <><b className="text-fg">Customer privacy</b>: Permission <b className="text-fg">Required</b>, with <b className="text-fg">Analytics</b> and{" "}
              <b className="text-fg">Marketing</b> ticked (Shopify&apos;s default). Data sale: <b className="text-fg">Data collected does not qualify as data sale</b>.</>,
              <>Cookie banner, in Shopify admin › <b className="text-fg">Settings › Customer privacy › Cookie banner</b>.{" "}
              <b className="text-fg">Selling to the EU, EEA, UK or Switzerland:</b> turn it on with <b className="text-fg">Use automated settings</b> (or tick those regions);
              there the pixel starts after a visitor accepts, and without a banner it never starts.{" "}
              <b className="text-fg">Only outside those regions</b> (for example the US or Serbia): no banner is needed; Shopify allows analytics and marketing by
              default there and the pixel starts at once.</>,
              <>Delete the example code, paste the code below, then <b className="text-fg">Save</b> and <b className="text-fg">Connect</b>.</>,
              <>Tag your ads: Meta URL parameters <code className="font-mono text-[12px] break-all">utm_source=facebook&amp;utm_medium=paid&amp;utm_campaign={"{{campaign.id}}"}&amp;utm_content={"{{ad.id}}"}</code>.</>,
            ]}
          />
          <PixelSnippet code={code} />
        </Panel>

        <Panel>
          <PanelHeader title="2. Allowed shop addresses and lookback" description="The pixel posts from your shop's pages; only these addresses may send events with this key." />
          <PixelSettingsForm origins={cfg.allowedOrigins} lookbackDays={cfg.lookbackDays} disabled={readOnly} />
        </Panel>

        <Panel>
          <PanelHeader
            title="Ingest key"
            description="Public by design: it sits in your shop's pixel code and can only add events to this store, from the addresses above. It cannot read anything. Rotate it if someone floods the store with fake events."
            actions={
              <ActionButton action={rotatePixelKeyAction} disabled={readOnly} variant="danger" confirmText="Rotate the key? The pixel in Shopify stops sending until you paste the new code.">
                Rotate key
              </ActionButton>
            }
          />
          <p className="border-t border-border px-5 py-3 font-mono text-[12px] text-fg-2">
            {cfg.ingestKey.slice(0, 10)}… · created {dateTime.format(cfg.createdAt)}
            {cfg.rotatedAt ? ` · rotated ${dateTime.format(cfg.rotatedAt)}` : ""}
          </p>
        </Panel>

        <Panel>
          <PanelHeader title="Consent and privacy" />
          <ul className="grid list-disc gap-1.5 border-t border-border py-3 pr-5 pl-10 text-[13px] text-fg-2">
            <li>
              Shopify runs custom pixels under its Customer Privacy API. In the cookie banner&apos;s regions the pixel only starts after the visitor accepts; everywhere
              else Shopify allows analytics and marketing by default and the pixel starts at once. The code also follows{" "}
              <code className="font-mono text-[12px]">init.customerPrivacy</code> and its updates, and stops as soon as the visitor declines analytics or marketing.
            </li>
            <li>
              Stored: the event, its time, page host and path (no query string), UTM tags, which ad click id was present (not its value), referrer host, a hash of a random
              visitor id, the order id and total at checkout, and a shortened browser name. Never stored: email, phone, name, address or IP address.
            </li>
            <li>Events are deleted with the store&apos;s data, by customer erasure (through their orders) and by DATA_RETENTION_DAYS.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
