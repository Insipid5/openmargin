import { PageHeader } from "@/components/shell/page-header";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { listSyncRuns } from "@/lib/data";
import { integer } from "@/lib/format";
import { requireViewer } from "@/lib/auth";

export const metadata = { title: "Sync log" };

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function duration(start: Date, end: Date | null) {
  if (!end) return "—";
  const s = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

const PROVIDER = { shopify: "Shopify", meta: "Meta Ads" } as Record<string, string>;

export default async function SyncPage() {
  await requireViewer();
  const runs = await listSyncRuns(100);
  return (
    <>
      <PageHeader title="Sync log" description="Every sync, what it fetched and what went wrong. Syncs are incremental, so running one again is always safe." />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader title="Recent runs" description={`${runs.length} most recent`} />
          {runs.length === 0 ? (
            <p className="border-t border-border px-5 py-12 text-center text-[13px] text-muted">
              No syncs yet. Connect Shopify or Meta and the first sync starts on its own.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]">
                <caption className="sr-only">Sync runs</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Source", "Status", "Started", "Took", "Records", "Trigger", "Details"].map((h, i) => (
                      <th key={h} scope="col" className={`py-2 font-medium ${i === 0 ? "pl-5 text-left" : i === 4 ? "px-4 text-right" : "px-4 text-left"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} className="rule-t align-top">
                      <th scope="row" className="py-2.5 pl-5 text-left font-medium">
                        {PROVIDER[r.provider] ?? r.provider}
                      </th>
                      <td className="px-4 py-2.5">
                        <Badge tone={r.status === "success" ? "success" : r.status === "error" ? "danger" : "warning"}>
                          <StatusDot tone={r.status === "success" ? "success" : r.status === "error" ? "danger" : "warning"} />
                          {r.status === "success" ? "Succeeded" : r.status === "error" ? "Failed" : "Running"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-fg-2 num">{dateTime.format(r.startedAt)}</td>
                      <td className="px-4 py-2.5 text-fg-2 num">{duration(r.startedAt, r.finishedAt)}</td>
                      <td className="px-4 py-2.5 text-right text-fg-2 num">{integer(r.records)}</td>
                      <td className="px-4 py-2.5 text-fg-2 capitalize">{r.trigger}</td>
                      <td className={`max-w-[360px] px-4 py-2.5 ${r.status === "error" ? "text-loss" : "text-muted"}`}>{r.message ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader title="Scheduled syncs" description="Call the cron endpoint from any scheduler (Railway cron, GitHub Actions, crontab). Every hour is plenty." />
          <div className="border-t border-border px-5 py-4">
            <pre className="overflow-x-auto rounded-lg bg-surface-2 px-4 py-3 font-mono text-[12px] leading-relaxed text-fg-2">
              {`curl -X POST "$APP_URL/api/cron/sync" \\\n  -H "Authorization: Bearer $CRON_SECRET"`}
            </pre>
            <p className="mt-2 text-xs text-muted">
              APP_URL is where this app is served. Set CRON_SECRET in the environment first; without it the endpoint stays switched off.
            </p>
          </div>
        </Panel>
      </div>
    </>
  );
}
