import { ActionButton } from "@/components/action-button";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { AddChannelForm, DigestSettingsForm } from "@/components/digest-forms";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { deleteChannelAction, sendTestAction, setChannelEnabledAction } from "@/app/digest-actions";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listAlertRules, listChannels, recentNotifications, requireStoreData } from "@/lib/data";
import { env } from "@/lib/env";
import { CHANNEL_LABEL, previewFor } from "@/lib/notify/channels";
import { ALERT_DEFAULTS } from "@/lib/notify/format";
import { buildDailyReport } from "@/lib/notify/report";
import { emailReady } from "@/lib/notify/send";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Digest & alerts" };

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function DigestPage() {
  const viewer = await requireViewer();
  await requireStoreData();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [settings, rules, channels, log, report, { DigestSlip }] = await Promise.all([
    getSettings(),
    listAlertRules(),
    listChannels(),
    recentNotifications(),
    buildDailyReport(),
    themeSlots(),
  ]);
  const kinds = [...new Set(channels.map((c) => c.kind))];

  return (
    <>
      <PageHeader
        title="Digest & alerts"
        description="Yesterday's profit as a plain-text receipt, sent each morning to email, Slack, Discord or Telegram, with alerts when something needs a look."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid items-start gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
        <section aria-labelledby="preview-title" className="grid gap-3 lg:sticky lg:top-6">
          <div className="px-1">
            <h2 id="preview-title" className="text-[16px] font-semibold">
              Next digest, for {report.day}
            </h2>
            <p className="text-[13px] leading-snug text-muted">
              {demo ? "The demo only shows previews; it never sends anything." : "Exactly what the next digest will say. Alerts that fire are listed at the end."}
            </p>
          </div>
          <DigestSlip day={report.day} text={report.text} />
          {kinds.length ? (
            <details className="px-1 text-[13px]">
              <summary className="cursor-pointer text-fg-2 hover:text-fg">How it looks in {kinds.map((k) => CHANNEL_LABEL[k]).join(", ")}</summary>
              {kinds.map((k) => (
                <div key={k} className="mt-3">
                  <p className="mb-1 text-muted label">{CHANNEL_LABEL[k]} message body</p>
                  <pre className="overflow-x-auto rounded-[var(--radius-control)] bg-surface px-4 py-3 font-mono text-[11px] text-fg-2">{previewFor(k, report.text)}</pre>
                </div>
              ))}
            </details>
          ) : null}
        </section>
        <div className="grid min-w-0 gap-4">
        <Panel>
          <PanelHeader
            title="Schedule and alert rules"
            description="Sent by the cron route (POST /api/cron/sync) once a day, at or after the hour you pick. With the digest off, enabled alerts are still sent when they fire."
          />
          <DigestSettingsForm
            enabled={settings.digestEnabled}
            hour={settings.digestHour}
            disabled={readOnly}
            rules={rules.map((r) => ({ ...r, ...ALERT_DEFAULTS[r.kind], defaultThreshold: ALERT_DEFAULTS[r.kind].threshold }))}
          />
        </Panel>

        <Panel>
          <PanelHeader title="Channels" description="Webhook URLs and bot tokens are encrypted with APP_SECRET before they are stored." />
          {channels.length === 0 ? (
            <p className="border-t border-border px-5 py-6 text-[13px] text-muted">No channels yet. Add one below.</p>
          ) : (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[640px] text-[13px]">
                <caption className="sr-only">Notification channels</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Channel", "Destination", "Status", "Last sent", ""].map((h) => (
                      <th key={h} scope="col" className="px-5 py-2 text-left font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {channels.map((c) => (
                    <tr key={c.id} className="rule-t align-top">
                      <th scope="row" className="px-5 py-2.5 text-left font-medium">
                        {CHANNEL_LABEL[c.kind]}
                      </th>
                      <td className="px-5 py-2.5 font-mono text-[12px] text-fg-2">{c.display}</td>
                      <td className="px-5 py-2.5">
                        <Badge tone={c.lastError ? "danger" : c.enabled ? "success" : "neutral"}>{c.lastError ? "Last send failed" : c.enabled ? "On" : "Off"}</Badge>
                        {c.lastError ? <p className="mt-1 max-w-64 text-xs text-loss">{c.lastError}</p> : null}
                      </td>
                      <td className="px-5 py-2.5 text-fg-2">{c.lastSentAt ? dateTime.format(c.lastSentAt) : "Never"}</td>
                      <td className="px-5 py-2.5">
                        <div className="flex flex-wrap justify-end gap-2">
                          <ActionButton
                            action={sendTestAction.bind(null, c.id)}
                            disabled={readOnly || (c.kind === "email" && !env.smtpUrl)}
                            title={demo ? "The demo never sends; see the preview above." : undefined}
                          >
                            Send test
                          </ActionButton>
                          <ActionButton action={setChannelEnabledAction.bind(null, c.id, !c.enabled)} disabled={readOnly}>
                            {c.enabled ? "Turn off" : "Turn on"}
                          </ActionButton>
                          <ActionButton action={deleteChannelAction.bind(null, c.id)} variant="danger" confirmText="Delete this channel?" disabled={readOnly}>
                            Delete
                          </ActionButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-border">
            <AddChannelForm disabled={readOnly} emailReady={emailReady()} />
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Recent messages" description="The last 20 digests, alerts and tests, and whether they went through." />
          {log.length === 0 ? (
            <p className="border-t border-border px-5 py-6 text-[13px] text-muted">Nothing sent yet.</p>
          ) : (
            <ul className="border-t border-border text-[13px]">
              {log.map((l) => (
                <li key={l.id} className="flex flex-wrap gap-3 border-t border-border px-5 py-2 first:border-t-0">
                  <span className="w-28 text-fg-2">{dateTime.format(l.createdAt)}</span>
                  <Badge tone={l.status === "sent" ? "success" : "danger"}>{l.status}</Badge>
                  <span className="capitalize">{l.kind}</span>
                  <span className="text-muted">{l.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        </div>
      </div>
    </>
  );
}
