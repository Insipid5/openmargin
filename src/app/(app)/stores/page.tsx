import { asc, inArray } from "drizzle-orm";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { AddStoreForm, DeleteStoreForm, FxForm, RenameStoreForm, StoreCurrencyForm } from "@/components/store-forms";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { getDb } from "@/db";
import { connections } from "@/db/schema";
import { isDemo, requireOwnerPage } from "@/lib/auth";
import { settingsFor } from "@/lib/data";
import { fxTable, getInstance } from "@/lib/fx";
import { rateInto } from "@/lib/metrics";
import { visibleStores } from "@/lib/stores";

export const metadata = { title: "Stores & currency" };

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** `?store=2&currency=RSD` (from Connections) fills that store's currency field with RSD; nothing is saved by the link. */
function suggestion(params: Record<string, string | string[] | undefined>): { store: number; currency: string; reason?: string } | null {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const store = Number(one("store"));
  const currency = one("currency")?.trim().toUpperCase();
  if (!Number.isInteger(store) || !currency || !/^[A-Z]{3}$/.test(currency)) return null;
  const reason = one("reason") === "shopify" ? `Shopify reports ${currency} now` : undefined;
  return { store, currency, reason };
}

export default async function StoresPage({ searchParams }: { searchParams: SearchParams }) {
  await requireOwnerPage();
  const suggest = suggestion(await searchParams);
  const demo = isDemo();
  const readOnly = demo;
  const stores = await visibleStores();
  const db = await getDb();
  const [inst, conns, rows] = await Promise.all([
    getInstance(),
    db
      .select({ storeId: connections.storeId, provider: connections.provider, account: connections.account })
      .from(connections)
      .where(inArray(connections.storeId, stores.map((s) => s.id)))
      .orderBy(asc(connections.provider)),
    Promise.all(stores.map(async (s) => ({ store: s, settings: await settingsFor(s.id) }))),
  ]);
  const currencies = [...new Set(rows.map((r) => r.settings.currency))].sort();
  const table = fxTable(inst);
  const missing = currencies.filter((c) => rateInto(c, inst.reportingCurrency, table) === null);
  const source =
    inst.fxBase !== inst.reportingCurrency || !Object.keys(inst.fxRates).length
      ? "No rates saved yet."
      : inst.fxSource === "ecb"
        ? `European Central Bank reference rates of ${inst.fxDate}.`
        : `Typed in${inst.fxDate ? ` on ${inst.fxDate}` : ""}.`;

  return (
    <>
      <PageHeader
        title="Stores & currency"
        description="One install, several stores. Each store has its own Shopify and Meta connections, costs, COGS ledger, digest and API tokens."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader title="Stores" description="Switch between them at the top of the sidebar. Team members see only the stores you give them under Team." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[13px]">
              <caption className="sr-only">Stores</caption>
              <thead className="label text-muted">
                <tr>
                  {["Store", "Currency", "Connections", "Added", ""].map((x) => (
                    <th key={x || "actions"} scope="col" className="px-5 py-2 text-left font-medium">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ store, settings }) => {
                  const own = conns.filter((c) => c.storeId === store.id);
                  return (
                    <tr key={store.id} className="rule-t align-top">
                      <th scope="row" className="px-5 py-2.5 text-left font-medium">
                        <RenameStoreForm id={store.id} name={store.name} disabled={readOnly} />
                      </th>
                      <td className="px-5 py-2.5">
                        <StoreCurrencyForm
                          id={store.id}
                          currency={settings.currency}
                          suggest={suggest?.store === store.id ? suggest.currency : undefined}
                          reason={suggest?.store === store.id ? suggest.reason : undefined}
                          disabled={readOnly}
                        />
                        <span className="mt-1 block text-xs text-muted">{settings.timezone}</span>
                      </td>
                      <td className="px-5 py-2.5 text-fg-2">
                        {own.length ? (
                          <span className="flex flex-wrap gap-1.5">
                            {own.map((c) => (
                              <Badge key={c.provider} tone="success">
                                {c.provider === "shopify" ? "Shopify" : "Meta"}: {c.account}
                              </Badge>
                            ))}
                          </span>
                        ) : demo ? (
                          <Badge>Demo data</Badge>
                        ) : (
                          <Badge tone="warning">Not connected</Badge>
                        )}
                      </td>
                      <td className="px-5 py-2.5 whitespace-nowrap text-fg-2">{dateFmt.format(store.createdAt)}</td>
                      <td className="px-5 py-2.5 text-right">{stores.length > 1 ? <DeleteStoreForm id={store.id} name={store.name} disabled={readOnly} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="rule-t pt-4">
            <AddStoreForm disabled={readOnly} />
          </div>
        </Panel>
        <Panel aria-labelledby="fx-title">
          <PanelHeader
            title={<span id="fx-title">Reporting currency and rates</span>}
            description={
              <>
                Each store keeps its own currency everywhere else. Only the combined <b>All stores</b> view converts, with the rates below: every money
                amount of a store times its rate. {source}
              </>
            }
            actions={missing.length ? <Badge tone="warning">No rate for {missing.join(", ")}</Badge> : <Badge tone="success">Every store has a rate</Badge>}
          />
          <FxForm
            reportingCurrency={inst.reportingCurrency}
            currencies={currencies}
            rates={inst.fxBase === inst.reportingCurrency ? inst.fxRates : {}}
            fxAuto={inst.fxAuto}
            disabled={readOnly}
          />
        </Panel>
      </div>
    </>
  );
}
