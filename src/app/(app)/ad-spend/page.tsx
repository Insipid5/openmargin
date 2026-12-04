import { importSpendCsvAction, deleteManualSpendAction } from "@/app/data-actions";
import { ActionButton } from "@/components/action-button";
import { CsvImportForm } from "@/components/csv-import-form";
import { ManualSpendForm } from "@/components/data-forms";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { CHANNEL_LABEL, MANUAL_CHANNELS } from "@/lib/ad-spend";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listManualSpend, storeToday } from "@/lib/data";
import { money, relativeTime } from "@/lib/format";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { rotateAdIngestKeyAction } from "@/app/switch-actions";
import { CodeBox } from "@/components/code-box";
import { Badge } from "@/components/ui/badge";
import { StepList } from "@/components/ui/steps";
import { getDb } from "@/db";
import { adIngest } from "@/db/schema";
import { generateGoogleAdsScript } from "@/lib/ads-ingest/script";
import { MAX_INGEST_ROWS } from "@/lib/ads-ingest/payload";
import { requestOrigin } from "@/lib/origin";
import { decryptSecret } from "@/lib/secrets";
import { currentStore } from "@/lib/stores";

export const metadata = { title: "Other ad spend" };

export default async function AdSpendPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [settings, rows, today, store, origin] = await Promise.all([getSettings(), listManualSpend(400), storeToday(), currentStore(), requestOrigin()]);
  const [ingest] = await (await getDb()).select().from(adIngest).where(eq(adIngest.storeId, store.id));
  let script: string | null = null;
  try {
    script = ingest
      ? generateGoogleAdsScript({ endpoint: `${origin}/api/ingest/ads`, key: decryptSecret(ingest.encryptedKey), storeName: store.name, generatedOn: today })
      : null;
  } catch {
    // Undecryptable after an APP_SECRET change: a new key is needed.
    script = null;
  }
  // A server component renders once per request, so reading the clock here is stable.
  // eslint-disable-next-line react-hooks/purity
  const silent = ingest?.lastPushAt ? Date.now() - ingest.lastPushAt.getTime() > 2 * 86_400_000 : false;
  const c = settings.currency;
  const channels = MANUAL_CHANNELS.map((value) => ({ value, label: CHANNEL_LABEL[value] }));
  const totals = MANUAL_CHANNELS.map((ch) => ({ ch, spend: rows.filter((r) => r.channel === ch).reduce((n, r) => n + r.spend, 0) })).filter((t) => t.spend > 0);

  return (
    <>
      <PageHeader
        title="Other ad spend"
        description="Daily spend for channels without a synced connection: Google, TikTok, Microsoft (Bing), Pinterest or anything else. It counts in ad spend, MER, CAC, net profit and the Ads page next to Meta."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel id="google-ads-script" data-testid="google-ads-script">
          <PanelHeader
            title={
              <span className="flex flex-wrap items-center gap-2">
                Google Ads: daily spend by script <Badge tone="warning">Beta</Badge>
              </span>
            }
            description="A script you paste into Google Ads sends each campaign's cost, clicks, conversions and value here once a day. No developer token or API approval: it runs inside your own account and only reads reports. Not yet run in a live Google Ads account."
            actions={
              <ActionButton
                action={rotateAdIngestKeyAction}
                variant={ingest ? "outline" : "primary"}
                confirmText={ingest ? "Make a new key? The script now in Google Ads stops working until you paste the new one." : undefined}
                disabled={readOnly}
              >
                {ingest ? "New key" : "Create the script"}
              </ActionButton>
            }
          />
          <div className="grid gap-4 px-5 pb-5">
            {ingest ? (
              <p
                className={`rounded-lg px-3 py-2 text-[13px] ${ingest.lastError || silent ? "bg-loss-soft text-loss" : "bg-surface-2 text-fg-2"}`}
                data-testid="script-status"
              >
                {ingest.lastPushAt
                  ? `Last push ${relativeTime(ingest.lastPushAt)}: ${ingest.lastPushRows ?? 0} campaign days${ingest.lastPushAccount ? ` from account ${ingest.lastPushAccount}` : ""}.`
                  : "Waiting for the first push."}
                {silent ? " Nothing for more than two days: check the script's schedule in Google Ads." : ""}
                {ingest.lastError ? ` Last refused push: ${ingest.lastError}` : ""}
              </p>
            ) : null}
            <StepList
              variant="guide"
              items={[
                <>In Google Ads open Tools › Bulk actions › Scripts and press + to add a script.</>,
                <>Delete the sample code, paste the script below, and press Authorise.</>,
                <>Press Preview: the log should end with &ldquo;OpenMargin answered 200&rdquo;. Then Save.</>,
                <>Set Frequency to Daily, at an hour after midnight in the account&rsquo;s time zone.</>,
              ]}
            />
            {script ? (
              <CodeBox code={script} label="Google Ads Script" testId="ads-script" />
            ) : ingest ? (
              <p className="text-[13px] text-loss">The saved key cannot be read (APP_SECRET changed). Press New key and paste the new script.</p>
            ) : null}
            <p className="text-xs leading-relaxed text-muted">
              Each run sends today and the 7 days before; days sent again replace what is stored, so nothing is counted twice. The address in the script can
              only add Google spend to this store and is refused once you make a new key. Limits: {MAX_INGEST_ROWS.toLocaleString("en-US")} campaign days and 1
              MB per request (the script splits bigger accounts), 12 pushes a minute per store; Google allows a script 30 minutes and 20,000 URL fetches a day.
              Amounts in another currency are converted at each day&rsquo;s ECB rate. Details in docs/google-tiktok.md.
            </p>
          </div>
        </Panel>

        <Panel data-testid="report-files">
          <PanelHeader
            title={
              <span className="flex flex-wrap items-center gap-2">
                TikTok, Microsoft and Pinterest: drop the report file <Badge tone="warning">Beta</Badge>
              </span>
            }
            description="Download a campaign report by day as CSV (or schedule it by email in TikTok Ads Manager) and drop it on the Import page. The format and channel are recognised; campaigns show on the Ads page next to Meta."
            actions={
              <Button asChild variant="primary" size="sm">
                <Link href="/import?target=ad_spend">Import a report</Link>
              </Button>
            }
          />
        </Panel>
        <Panel>
          <PanelHeader
            title="Add a day"
            description="Saving the same day and channel again replaces it. Conversions and value are optional; they only feed the platform ROAS column."
          />
          <ManualSpendForm channels={channels} today={today} currency={c} disabled={readOnly} />
        </Panel>

        <Panel>
          <PanelHeader
            title="Import CSV"
            description="Columns: date, channel, spend, and optionally conversions and conversion_value. Export a daily report from the ad platform and rename the columns. Rows for the same day and channel are added together, then replace what is stored."
          />
          <CsvImportForm
            action={importSpendCsvAction}
            id="spend-csv"
            label="Import spend"
            placeholder={"date,channel,spend,conversions,conversion_value\n2026-11-30,google,182.40,4,311.50"}
            disabled={readOnly}
          >
            <Field label="Channel for rows without a channel column" htmlFor="spend-csv-channel" className="max-w-72">
              <Select id="spend-csv-channel" name="channel" defaultValue="" disabled={readOnly}>
                <option value="">None: every row has a channel</option>
                {channels.map((ch) => (
                  <option key={ch.value} value={ch.value}>
                    {ch.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Currency of the amounts"
              htmlFor="spend-csv-currency"
              className="max-w-72"
              hint={`Other than ${c}: each day is converted at the ECB rate of that day.`}
            >
              <Input id="spend-csv-currency" name="currency" defaultValue={c} maxLength={3} pattern="[A-Za-z]{3}" disabled={readOnly} autoComplete="off" />
            </Field>
          </CsvImportForm>
        </Panel>

        <Panel>
          <PanelHeader
            title="Entered spend"
            description={totals.length ? totals.map((t) => `${CHANNEL_LABEL[t.ch]} ${money(t.spend, c)}`).join(" · ") : "Nothing entered yet."}
          />
          {rows.length ? (
            <div className="max-h-[520px] overflow-auto border-t border-border">
              <table className="w-full min-w-[640px] text-[13px]">
                <caption className="sr-only">Manual ad spend</caption>
                <thead className="sticky top-0 bg-surface text-muted label">
                  <tr>
                    {["Date", "Channel", "Spend", "Conversions", "Value", ""].map((h, i) => (
                      <th key={h || "actions"} scope="col" className={`px-5 py-2 font-medium ${i < 2 ? "text-left" : "text-right"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.date}-${r.channel}`} className="rule-t">
                      <th scope="row" className="px-5 py-1.5 text-left font-medium">
                        {r.date}
                      </th>
                      <td className="px-5 py-1.5">{CHANNEL_LABEL[r.channel]}</td>
                      <td className="px-5 py-1.5 text-right num">
                        {money(r.spend, c, { cents: true })}
                        {r.currency && r.originalSpend !== null ? (
                          <span className="block text-[11px] text-muted" data-fx-note>
                            {money(r.originalSpend, r.currency, { cents: true })} converted at {r.fxSource === "ecb" ? "ECB" : "typed-in"} rate of {r.fxDate}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-5 py-1.5 text-right num">{r.conversions ?? "—"}</td>
                      <td className="px-5 py-1.5 text-right num">{r.conversionValue === null ? "—" : money(r.conversionValue, c, { cents: true })}</td>
                      <td className="px-5 py-1.5 text-right">
                        <ActionButton
                          action={deleteManualSpendAction.bind(null, r.date, r.channel)}
                          variant="ghost"
                          confirmText="Delete this day?"
                          disabled={readOnly}
                        >
                          Delete
                        </ActionButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>
      </div>
    </>
  );
}
