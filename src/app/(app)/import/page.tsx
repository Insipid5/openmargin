import { Download } from "lucide-react";
import { undoImportAction } from "@/app/switch-actions";
import { ActionButton } from "@/components/action-button";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { ImportWizard } from "@/components/import-wizard";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { getDb } from "@/db";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings } from "@/lib/data";
import { param, type SearchParams } from "@/lib/range";
import { currentStoreId } from "@/lib/stores";
import { listImports } from "@/lib/switch/apply";
import { PRESETS, TARGETS, type TargetId } from "@/lib/switch/presets";

export const metadata = { title: "Import & export" };

const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export default async function ImportPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const q = await searchParams;
  const wanted = param(q, "target");
  const target = wanted && wanted in TARGETS ? (wanted as TargetId) : null;
  const [settings, storeId] = await Promise.all([getSettings(), currentStoreId()]);
  const imports = await listImports(await getDb(), storeId, 8);
  const latest = imports.find((i) => !i.undoneAt);

  return (
    <>
      <PageHeader
        title="Import & export"
        description="Bring your product costs, past ad spend and expenses from the tool you are leaving, and take everything with you again whenever you like."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader
            title="Import a file"
            description="Pick a CSV: the format is recognised, the columns are matched for you, and nothing is written until you have seen the check. Importing the same file twice changes nothing; the last import can be undone."
          />
          <ImportWizard currency={settings.currency} defaultTarget={target} disabled={readOnly} />
        </Panel>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel>
            <PanelHeader
              title="Recognised formats"
              description="Beta formats are built from each vendor's documented columns, not yet from a real file. The preview shows what they read; send us a sample if one is off."
            />
            <ul className="grid gap-1.5 px-5 pb-4 text-[13px]">
              {PRESETS.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    {p.label} <span className="text-muted">→ {TARGETS[p.target].label.toLowerCase()}</span>
                  </span>
                  {p.beta ? <Badge tone="warning">Beta</Badge> : <Badge tone="success">Tested</Badge>}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel>
            <PanelHeader
              title="Export everything"
              description="One ZIP with a CSV per table (orders, lines, refunds, products, costs, ad spend, campaigns, settings, daily P&L) and the same data as one JSON file. No credentials."
            />
            <div className="flex flex-wrap gap-2 px-5 pb-4">
              <Button asChild variant="primary" size="sm">
                <a href="/api/export/all" download data-testid="export-all">
                  <Download aria-hidden /> Download all data (ZIP)
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/api/export/cogs" download>
                  COGS ledger (CSV)
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/api/export/daily?range=90" download>
                  Daily P&amp;L, 90 days (CSV)
                </a>
              </Button>
            </div>
          </Panel>
        </div>

        <Panel>
          <PanelHeader
            title="Recent imports"
            description="Undo puts back exactly what the latest import replaced."
            actions={
              latest ? (
                <ActionButton action={undoImportAction} variant="danger" confirmText="Undo the latest import?" disabled={readOnly}>
                  Undo latest import
                </ActionButton>
              ) : null
            }
          />
          {imports.length ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[560px] text-[13px]">
                <caption className="sr-only">Recent imports</caption>
                <thead className="text-muted label">
                  <tr>
                    {["When (UTC)", "File", "Into", "New", "Changed", "Unchanged", "Skipped", ""].map((h, i) => (
                      <th key={h || "state"} scope="col" className={`px-5 py-2 font-medium ${i < 3 ? "text-left" : "text-right"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {imports.map((i) => (
                    <tr key={i.id} className="rule-t">
                      <td className="px-5 py-1.5 whitespace-nowrap">{dateTime.format(i.createdAt)}</td>
                      <td className="max-w-[220px] truncate px-5 py-1.5">{i.fileName ?? "—"}</td>
                      <td className="px-5 py-1.5">{TARGETS[i.target as TargetId]?.label.split(" (")[0] ?? i.target}</td>
                      <td className="px-5 py-1.5 text-right num">{i.added}</td>
                      <td className="px-5 py-1.5 text-right num">{i.changed}</td>
                      <td className="px-5 py-1.5 text-right num">{i.unchanged}</td>
                      <td className="px-5 py-1.5 text-right num">{i.skipped}</td>
                      <td className="px-5 py-1.5 text-right">{i.undoneAt ? <Badge>Undone</Badge> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 pb-4 text-[13px] text-muted">No imports yet.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
