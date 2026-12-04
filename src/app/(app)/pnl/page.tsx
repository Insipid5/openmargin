import { Download } from "lucide-react";
import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { ACCOUNTS, journalLines, PLAIN_COLUMNS, QBO_COLUMNS, XERO_COLUMNS } from "@/lib/accounting";
import { pnlMonth } from "@/lib/api/cost-rules";
import { requireViewer } from "@/lib/auth";
import { monthlyPnl, type PnlLine } from "@/lib/cost-rules-data";
import { requireStoreData, storeName, storeToday } from "@/lib/data";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Monthly P&L" };

function months(today: string, n = 12): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y!, m! - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

const label = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export default async function PnlPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireViewer();
  await requireStoreData();
  const sp = await searchParams;
  const today = await storeToday();
  const list = months(today);
  const requested = typeof sp.month === "string" && list.includes(sp.month) ? sp.month : await pnlMonth(undefined);
  const [p, store] = await Promise.all([monthlyPnl(requested), storeName()]);
  const c = p.currency;
  const journal = journalLines(p);
  const fmt = (l: PnlLine) => (l.line === "Orders" ? String(l.amount) : money(l.amount, c, { cents: true }));

  return (
    <>
      <PageHeader
        title="Monthly P&L"
        description="One month, every line, for your accountant: the same numbers as the Overview, with each expense on its own line. Download it as a plain table or as a journal for QuickBooks Online or Xero, or print it to PDF."
        actions={
          <span data-print-hide className="flex flex-wrap gap-2.5">
            <PrintButton />
          </span>
        }
      />
      <nav aria-label="Month" data-print-hide className="mb-4 flex flex-wrap gap-1.5">
        {list.map((m) => (
          <Link
            key={m}
            href={`/pnl?month=${m}`}
            aria-current={m === p.month ? "page" : undefined}
            className={cn(
              "rounded-[var(--radius-control)] border border-border px-2.5 py-1 text-[12.5px] num text-fg-2 hover:text-fg",
              m === p.month && "border-[var(--border-strong)] bg-surface-2 font-semibold text-fg",
            )}
          >
            {label(m)}
          </Link>
        ))}
      </nav>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel aria-labelledby="pnl-title">
          <PanelHeader
            title={<span id="pnl-title">{`${store}: profit and loss, ${label(p.month)}`}</span>}
            description={`${p.range.from} to ${p.range.to}${p.partial ? " (month to date)" : ""}. Amounts in ${c}. Tax is not revenue; refunds count on the day they were issued.`}
          />
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full min-w-[360px] text-[13px]" data-print-table data-pnl>
              <caption className="sr-only">Monthly profit and loss</caption>
              <thead className="text-muted label">
                <tr>
                  <th scope="col" className="px-5 py-2 text-left font-medium">
                    Line
                  </th>
                  <th scope="col" className="px-5 py-2 text-right font-medium">
                    {c}
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.lines.map((l, i) => {
                  const heading = i === 0 || p.lines[i - 1]!.section !== l.section;
                  const result = l.section === "Result";
                  return (
                    <tr key={`${l.section}-${l.line}-${i}`} className={cn("rule-t", result && "font-semibold")}>
                      <th scope="row" className={cn("px-5 py-1.5 text-left", result ? "font-semibold" : "font-normal")}>
                        {heading && !result ? <span className="mb-0.5 block text-[11.5px] tracking-wide text-muted label">{l.section}</span> : null}
                        {l.line}
                      </th>
                      <td className={cn("px-5 py-1.5 text-right align-bottom num", l.amount < 0 && l.section !== "Memo" && "text-fg-2")}>{fmt(l)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {p.taxByCountry.length ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[360px] text-[13px]" data-print-table>
                <caption className="px-5 pt-3 text-left text-[13px] font-medium text-fg">Tax by ship-to country</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Country", "Collected", "Refunded"].map((h, i) => (
                      <th key={h} scope="col" className={`px-5 py-2 font-medium ${i ? "text-right" : "text-left"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.taxByCountry.map((t) => (
                    <tr key={t.country} className="rule-t">
                      <th scope="row" className="px-5 py-1.5 text-left font-normal">
                        {t.country}
                      </th>
                      <td className="px-5 py-1.5 text-right num">{money(t.collected, c, { cents: true })}</td>
                      <td className="px-5 py-1.5 text-right num">{money(t.refunded, c, { cents: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>
        <div className="grid gap-4" data-print-hide>
          <Panel aria-labelledby="pnl-export-title">
            <PanelHeader title={<span id="pnl-export-title">Download</span>} description="CSV files. Amounts are plain numbers with a dot for decimals." />
            <ul className="grid gap-3 px-5 pb-4 text-[13px]">
              {[
                { format: "plain", title: "Plain P&L table", columns: PLAIN_COLUMNS, note: "One row per line, for a spreadsheet or the accountant." },
                { format: "quickbooks", title: "QuickBooks Online journal", columns: QBO_COLUMNS, note: "Import under Settings › Import data › Journal entries; map the account names to your chart." },
                { format: "xero", title: "Xero manual journal", columns: XERO_COLUMNS, note: "Import under Accounting › Manual journals › Import. Debits positive, credits negative." },
              ].map((f) => (
                <li key={f.format} className="grid gap-1">
                  <Button asChild variant="outline" className="w-fit">
                    <a href={`/api/export/pnl?month=${p.month}&format=${f.format}`} download data-pnl-download={f.format}>
                      <Download aria-hidden />
                      {f.title}
                    </a>
                  </Button>
                  <span className="text-muted">{f.note}</span>
                  <span className="font-mono text-[11px] break-words text-fg-2">{f.columns.join(", ")}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel aria-labelledby="pnl-journal-title">
            <PanelHeader
              title={<span id="pnl-journal-title">Journal preview</span>}
              description="The month as one balanced entry against a clearing account: revenue credited, costs debited, the clearing line takes the net profit. See docs/cost-rules.md for the accounts."
            />
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[300px] text-[12.5px]">
                <caption className="sr-only">Journal lines</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Account", "Debit", "Credit"].map((h, i) => (
                      <th key={h} scope="col" className={`px-4 py-1.5 font-medium ${i ? "text-right" : "text-left"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {journal.map((l, i) => (
                    <tr key={i} className="rule-t">
                      <th scope="row" className="px-4 py-1 text-left font-normal">
                        {ACCOUNTS[l.account].label}
                        <span className="block text-[11px] text-muted">{l.description}</span>
                      </th>
                      <td className="px-4 py-1 text-right num">{l.cents > 0 ? money(l.cents / 100, c, { cents: true }) : ""}</td>
                      <td className="px-4 py-1 text-right num">{l.cents < 0 ? money(-l.cents / 100, c, { cents: true }) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
