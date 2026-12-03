import { importSpendCsvAction, deleteManualSpendAction } from "@/app/data-actions";
import { ActionButton } from "@/components/action-button";
import { CsvImportForm } from "@/components/csv-import-form";
import { ManualSpendForm } from "@/components/data-forms";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { Field, Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { CHANNEL_LABEL, MANUAL_CHANNELS } from "@/lib/ad-spend";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listManualSpend, storeToday } from "@/lib/data";
import { money } from "@/lib/format";

export const metadata = { title: "Other ad spend" };

export default async function AdSpendPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [settings, rows, today] = await Promise.all([getSettings(), listManualSpend(400), storeToday()]);
  const c = settings.currency;
  const channels = MANUAL_CHANNELS.map((value) => ({ value, label: CHANNEL_LABEL[value] }));
  const totals = MANUAL_CHANNELS.map((ch) => ({ ch, spend: rows.filter((r) => r.channel === ch).reduce((n, r) => n + r.spend, 0) })).filter((t) => t.spend > 0);

  return (
    <>
      <PageHeader
        title="Other ad spend"
        description="Daily spend for channels without a connector: Google, TikTok, Microsoft (Bing), Pinterest or anything else. It counts in ad spend, MER, CAC, net profit and the Ads page next to Meta."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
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
            <Field label="Currency of the amounts" htmlFor="spend-csv-currency" className="max-w-72" hint={`Other than ${c}: each day is converted at the ECB rate of that day.`}>
              <Input id="spend-csv-currency" name="currency" defaultValue={c} maxLength={3} pattern="[A-Za-z]{3}" disabled={readOnly} autoComplete="off" />
            </Field>
          </CsvImportForm>
        </Panel>

        <Panel>
          <PanelHeader title="Entered spend" description={totals.length ? totals.map((t) => `${CHANNEL_LABEL[t.ch]} ${money(t.spend, c)}`).join(" · ") : "Nothing entered yet."} />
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
                        <ActionButton action={deleteManualSpendAction.bind(null, r.date, r.channel)} variant="ghost" confirmText="Delete this day?" disabled={readOnly}>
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
