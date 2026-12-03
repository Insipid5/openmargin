import { Download } from "lucide-react";
import { deleteCostEntryAction, importCogsCsvAction } from "@/app/data-actions";
import { ActionButton } from "@/components/action-button";
import { CsvImportForm } from "@/components/csv-import-form";
import { CostEntryForm } from "@/components/data-forms";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listCostLedger, storeToday } from "@/lib/data";
import { money } from "@/lib/format";

export const metadata = { title: "COGS ledger" };

const SOURCE: Record<string, string> = { shopify: "Shopify", manual: "Typed in", csv: "CSV import" };

export default async function CogsPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [settings, variants, today] = await Promise.all([getSettings(), listCostLedger(), storeToday()]);
  const c = settings.currency;
  const label = (v: (typeof variants)[number]) => `${v.productTitle}${v.title !== "Default Title" ? ` (${v.title})` : ""}${v.sku ? ` · ${v.sku}` : ""}`;

  return (
    <>
      <PageHeader
        title="COGS ledger"
        description="Unit cost per variant with the date it applies from. Each order uses the cost valid on its order day, so a new supplier price never rewrites last month's profit."
        actions={
          <Button asChild variant="outline">
            <a href="/api/export/cogs" download>
              <Download aria-hidden />
              Export CSV
            </a>
          </Button>
        }
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader
            title="How costs are chosen"
            description="1. The latest ledger entry on or before the order day. 2. Otherwise the Shopify cost saved on the order when it was first synced. 3. Otherwise the earliest ledger entry (backfill). 4. Otherwise today's Shopify cost. 5. Otherwise your default COGS %. When a cost changes in Shopify, the sync adds it here dated that day."
          />
        </Panel>
        <Panel>
          <PanelHeader title="Add a cost" />
          <CostEntryForm variants={variants.map((v) => ({ id: v.id, label: label(v) }))} today={today} currency={c} disabled={readOnly} />
        </Panel>
        <Panel>
          <PanelHeader
            title="Import CSV"
            description="Columns: variant_id or sku, effective_from, unit_cost. The export above is a ready template: it lists every entry plus a blank row per variant dated today; fill in unit_cost where it changed. Blank costs are skipped."
          />
          <CsvImportForm action={importCogsCsvAction} id="cogs-csv" label="Import costs" placeholder={"sku,effective_from,unit_cost\nGRD-STL,2026-11-01,47.50"} disabled={readOnly} />
        </Panel>
        <Panel>
          <PanelHeader title="Ledger" description={`${variants.length} variants. Newest entry first.`} />
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full min-w-[720px] text-[13px]">
              <caption className="sr-only">COGS ledger</caption>
              <thead className="text-muted label">
                <tr>
                  {["Variant", "Price", "Shopify cost now", "Entries (effective from · cost · source)"].map((h, i) => (
                    <th key={h} scope="col" className={`px-5 py-2 font-medium ${i === 0 || i === 3 ? "text-left" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => (
                  <tr key={v.id} className="rule-t align-top">
                    <th scope="row" className="px-5 py-2 text-left font-medium">
                      {label(v)}
                    </th>
                    <td className="px-5 py-2 text-right num">{money(v.price, c, { cents: true })}</td>
                    <td className="px-5 py-2 text-right num">{v.shopifyCost === null ? "—" : money(v.shopifyCost, c, { cents: true })}</td>
                    <td className="px-5 py-2">
                      {v.entries.length === 0 ? (
                        <span className="text-muted">No entries: uses the default COGS of {settings.defaultCogsPercent}%</span>
                      ) : (
                        <ul className="grid gap-1">
                          {v.entries.map((e) => (
                            <li key={e.effectiveFrom} className="flex items-start justify-between gap-3">
                              <span className="num">
                                {e.effectiveFrom} · {money(e.unitCost, c, { cents: true })} · <span className="text-muted">{SOURCE[e.source] ?? e.source}</span>
                              </span>
                              <ActionButton action={deleteCostEntryAction.bind(null, v.id, e.effectiveFrom)} variant="ghost" confirmText="Delete this cost entry?" disabled={readOnly}>
                                Delete
                              </ActionButton>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}
