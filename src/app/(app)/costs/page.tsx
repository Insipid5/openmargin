import { Download, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { clearShippingCostsAction, deleteCostRuleAction, deleteExpenseAction, importRatesCsvAction, importShippingCostsAction, rereadOrderDetailsAction } from "@/app/cost-actions";
import { ActionButton } from "@/components/action-button";
import { CostRuleForm, ExpenseForm, ShopifyPaymentsPresetForm, type RuleFormOptions } from "@/components/cost-rule-forms";
import { CsvImportForm } from "@/components/csv-import-form";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { costRulesOverview, last30, unmatchedCostOrders } from "@/lib/cost-rules-data";
import { listCostKeys, listConnections, storeToday } from "@/lib/data";
import { money } from "@/lib/format";
import { orderPath } from "@/lib/order-path";
import { RULE_KINDS, SHOPIFY_PAYMENTS_RATES, type CostRule, type Expense, type RuleKind } from "@/lib/metrics/cost-rules";

export const metadata = { title: "Cost rules" };

const KIND_TITLE: Record<RuleKind, { title: string; description: string }> = {
  shipping: { title: "Shipping", description: "Carrier cost per parcel by country, weight band and carrier or method. Imported per-order costs win over these." },
  packaging: { title: "Packaging", description: "Per order. With a packaging or pick rule, the simple fulfilment cost in Costs & settings no longer applies." },
  pick: { title: "Pick fees", description: "Per item, as your warehouse or 3PL charges." },
  gateway: { title: "Payment fees", description: "Per gateway; without a matching rule, the fees in Costs & settings apply." },
  channel: { title: "Sales channel fees", description: "Commission of marketplaces and social shops on their orders." },
};

const c2 = (cents: number) => (cents / 100).toFixed(2);

function conditions(r: CostRule): string {
  const bits: string[] = [];
  if (r.countries.length) bits.push(r.countries.length > 6 ? `${r.countries.slice(0, 6).join(" ")} +${r.countries.length - 6}` : r.countries.join(" "));
  if (r.minGrams !== null || r.maxGrams !== null) bits.push(`${r.minGrams === null ? "0" : r.minGrams / 1000}–${r.maxGrams === null ? "∞" : r.maxGrams / 1000} kg`);
  if (r.methods.length) bits.push(`method ~ ${r.methods.join(" | ")}`);
  if (r.channels.length) bits.push(`channel ~ ${r.channels.join(" | ")}`);
  if (r.gateways.length) bits.push(r.gateways.join(", "));
  return bits.join(" · ") || "every order";
}

function amounts(r: CostRule, c: string): string {
  const bits: string[] = [];
  if (r.percent) bits.push(`${r.percent}%`);
  if (r.fixedCents || (!r.percent && !r.perKgCents && !r.perItemCents)) bits.push(`${c2(r.fixedCents)} ${c}`);
  if (r.perKgCents) bits.push(`${c2(r.perKgCents)}/kg`);
  if (r.perItemCents) bits.push(`${c2(r.perItemCents)}/item`);
  return bits.join(" + ");
}

const dates = (from: string | null, to: string | null) => (from || to ? `${from ?? "always"} → ${to ?? "open"}` : "always");

function expenseText(e: Expense, c: string): string {
  if (e.kind === "ad_spend_pct") return `${e.percent}% of ${e.channel ? `${e.channel} ` : ""}ad spend`;
  if (e.kind === "revenue_pct") return `${e.percent}% of net revenue`;
  const every = { once: "once", weekly: "a week", monthly: "a month", yearly: "a year" }[e.recurrence];
  return `${money(e.amount, c, { cents: true })} ${every}`;
}

export default async function CostRulesPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [{ settings: s, rules, expenses, overrides }, keys, today, conns, range] = await Promise.all([costRulesOverview(), listCostKeys(), storeToday(), listConnections(), last30()]);
  const health = await unmatchedCostOrders(range);
  const c = s.currency;
  const options: RuleFormOptions = {
    currency: c,
    countries: keys.countries,
    methods: [...new Set([...keys.carriers, ...keys.shippingMethods])],
    channels: keys.channels,
    gateways: [...new Set(["shopify_payments", "paypal", ...keys.gateways])],
  };
  const shopify = conns.find((x) => x.provider === "shopify");
  const unmatched = health.byKind.reduce((n, k) => n + k.count, 0);

  return (
    <>
      <PageHeader
        title="Cost rules"
        description="Costs the way you are actually charged: shipping by country, weight and carrier, packaging, pick fees, payment and channel fees, and dated expenses. Every order receipt names the rule behind each cost."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/api/export/cost-rules" download>
                <Download aria-hidden />
                Rate table CSV
              </a>
            </Button>
            <Button asChild variant="outline">
              <Link href="/pnl">
                <FileSpreadsheet aria-hidden />
                Monthly P&amp;L
              </Link>
            </Button>
          </>
        }
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel aria-labelledby="coverage-title" data-cost-health>
          <PanelHeader
            title={<span id="coverage-title">Last 30 days</span>}
            description={`${health.orders} orders. ${unmatched ? `${unmatched} cost line${unmatched === 1 ? "" : "s"} matched no rule and used the simple settings instead.` : "Every order matched a rule where rules exist."}`}
            actions={
              shopify ? (
                <ActionButton action={rereadOrderDetailsAction} disabled={readOnly} confirmText="Re-read every order of the last 365 days from Shopify? Nothing is counted twice.">
                  Re-read order details
                </ActionButton>
              ) : null
            }
          />
          <ul className="grid gap-1.5 px-5 pb-4 text-[13px]">
            {health.byKind.map((k) => (
              <li key={k.kind} className="flex flex-wrap items-baseline gap-2">
                <Badge tone="warning">{KIND_TITLE[k.kind].title}</Badge>
                <span>
                  {k.count} order{k.count === 1 ? "" : "s"} matched no rule, e.g.{" "}
                  {k.samples.map((x, i) => (
                    <span key={x.id}>
                      {i ? ", " : ""}
                      <Link className="underline underline-offset-2" href={orderPath(x.id)}>
                        {x.name}
                      </Link>{" "}
                      <span className="text-muted">
                        ({[x.country ?? "no country", x.weightGrams === null ? "no weight" : `${(x.weightGrams / 1000).toFixed(2)} kg`, x.method ?? "no method"].join(", ")})
                      </span>
                    </span>
                  ))}
                </span>
              </li>
            ))}
            {health.usesWeight && health.missingWeight ? <li className="text-warn">{health.missingWeight} orders have no weight: weight bands cannot match them. Re-read order details to fill them in.</li> : null}
            {health.usesCountry && health.missingCountry ? <li className="text-warn">{health.missingCountry} orders have no ship-to country: country rules cannot match them.</li> : null}
            {health.usesChannel && health.missingChannel ? <li className="text-warn">{health.missingChannel} orders have no sales channel.</li> : null}
            {overrides.count ? (
              <li>
                {overrides.count} orders use an imported shipping cost ({money(overrides.total, c, { cents: true })} in all), which wins over every rule.
              </li>
            ) : null}
          </ul>
        </Panel>

        <Panel>
          <PanelHeader
            title="How a cost is chosen"
            description="1. A shipping cost imported for that order. 2. Otherwise the matching rule in effect on the order day with the lowest priority number; on a tie the more specific rule (more conditions), then the later start date, then the lower rule number. 3. Otherwise the simple costs in Costs & settings, and the order is listed above. Rules are never written onto orders: changing one recalculates every report at once, and dates keep old months as they were."
          />
        </Panel>

        <Panel aria-labelledby="add-rule-title">
          <PanelHeader title={<span id="add-rule-title">Add a rule</span>} description="Test it first: you see the orders it would decide and how much it changes the last 30 days' net profit." />
          <CostRuleForm options={options} disabled={readOnly} />
        </Panel>

        {RULE_KINDS.map((kind) => {
          const list = rules.filter((r) => r.kind === kind);
          return (
            <Panel key={kind} aria-labelledby={`rules-${kind}`} data-rule-kind={kind}>
              <PanelHeader title={<span id={`rules-${kind}`}>{KIND_TITLE[kind].title}</span>} description={KIND_TITLE[kind].description} />
              {list.length === 0 ? (
                <p className="border-t border-border px-5 py-3 text-[13px] text-muted">No rules yet.</p>
              ) : (
                <div className="overflow-x-auto border-t border-border">
                  <table className="w-full min-w-[640px] text-[13px]">
                    <caption className="sr-only">{KIND_TITLE[kind].title} rules</caption>
                    <thead className="text-muted label">
                      <tr>
                        {["#", "Name", "Applies to", "Cost", "Dates", "Priority", ""].map((h, i) => (
                          <th key={i} scope="col" className={`px-3 py-2 font-medium first:pl-5 last:pr-5 ${i === 3 || i === 5 ? "text-right" : "text-left"}`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => (
                        <tr key={r.id} className="rule-t align-top" data-rule-id={r.id}>
                          <td className="px-3 py-2 pl-5 num text-muted">{r.id}</td>
                          <th scope="row" className="px-3 py-2 text-left font-medium">
                            {r.name}
                            <details className="mt-1 text-xs font-normal">
                              <summary className="w-fit cursor-pointer text-muted hover:text-fg">Edit</summary>
                              <div className="-mx-5 mt-2 min-w-[min(560px,80vw)] rounded-lg border border-border bg-surface">
                                <CostRuleForm rule={r} options={options} disabled={readOnly} formId={`rule-${r.id}`} />
                              </div>
                            </details>
                          </th>
                          <td className="px-3 py-2 text-fg-2">{conditions(r)}</td>
                          <td className="px-3 py-2 text-right num whitespace-nowrap">{amounts(r, c)}</td>
                          <td className="px-3 py-2 num whitespace-nowrap text-fg-2">{dates(r.effectiveFrom, r.effectiveTo)}</td>
                          <td className="px-3 py-2 text-right num">{r.priority}</td>
                          <td className="px-3 py-2 pr-5">
                            <ActionButton action={deleteCostRuleAction.bind(null, r.id)} variant="ghost" confirmText={`Delete the rule "${r.name}"?`} disabled={readOnly}>
                              Delete
                            </ActionButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {kind === "gateway" ? (
                <div className="border-t border-border">
                  <ShopifyPaymentsPresetForm presets={SHOPIFY_PAYMENTS_RATES} disabled={readOnly} />
                </div>
              ) : null}
            </Panel>
          );
        })}

        <Panel aria-labelledby="rates-csv-title">
          <PanelHeader
            title={<span id="rates-csv-title">Import a shipping rate table</span>}
            description="Columns: name, countries, methods, min_kg, max_kg, fixed, per_kg, per_item, priority, effective_from, effective_to. Importing the same file again updates the same rules: it never adds a rate twice. The Rate table CSV button above exports yours in this format."
          />
          <CsvImportForm
            action={importRatesCsvAction}
            id="rates-csv"
            label="Import rates"
            placeholder={"name,countries,methods,min_kg,max_kg,fixed,per_kg\nDHL Express zone 2,EU,DHL,0,2,19.80,0\nDHL Express zone 2,EU,DHL,2,10,19.80,4.40"}
            disabled={readOnly}
          />
        </Panel>

        <Panel aria-labelledby="ship-csv-title">
          <PanelHeader
            title={<span id="ship-csv-title">Shipping cost per order</span>}
            description="From a 3PL or label invoice: columns order (like #1001, or the Shopify order id) and shipping_cost. It replaces the rule's carrier cost for that order. One amount per order: a second import replaces it, so nothing is ever counted twice."
            actions={
              overrides.count ? (
                <ActionButton action={clearShippingCostsAction} variant="ghost" confirmText="Remove every imported shipping cost?" disabled={readOnly}>
                  Remove imported costs
                </ActionButton>
              ) : null
            }
          />
          <CsvImportForm action={importShippingCostsAction} id="ship-csv" label="Import shipping costs" placeholder={"order,shipping_cost\n#1001,7.40\n#1002,12.15"} disabled={readOnly} />
        </Panel>

        <Panel aria-labelledby="expenses-title" data-expenses>
          <PanelHeader
            title={<span id="expenses-title">Expenses</span>}
            description={`Rent, salaries, apps, a photo shoot, an agency's share of ad spend. Counted with fixed costs on the days they apply.${s.monthlyFixedCosts ? ` The ${money(s.monthlyFixedCosts, c)} monthly fixed costs in Costs & settings are counted as well.` : ""}`}
          />
          <ExpenseForm currency={c} today={today} disabled={readOnly} />
          {expenses.length ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[560px] text-[13px]">
                <caption className="sr-only">Expenses</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Expense", "Cost", "Dates", ""].map((h, i) => (
                      <th key={i} scope="col" className="px-3 py-2 text-left font-medium first:pl-5 last:pr-5">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((e) => (
                    <tr key={e.id} className="rule-t align-top">
                      <th scope="row" className="px-3 py-2 pl-5 text-left font-medium">
                        {e.name}
                        <details className="mt-1 text-xs font-normal">
                          <summary className="w-fit cursor-pointer text-muted hover:text-fg">Edit</summary>
                          <div className="-mx-5 mt-2 min-w-[min(560px,80vw)] rounded-lg border border-border bg-surface">
                            <ExpenseForm expense={e} currency={c} today={today} disabled={readOnly} formId={`expense-${e.id}`} />
                          </div>
                        </details>
                      </th>
                      <td className="px-3 py-2 num">{expenseText(e, c)}</td>
                      <td className="px-3 py-2 num whitespace-nowrap text-fg-2">{e.recurrence === "once" && e.kind === "fixed" ? e.startDate : dates(e.startDate, e.endDate)}</td>
                      <td className="px-3 py-2 pr-5 text-right">
                        <ActionButton action={deleteExpenseAction.bind(null, e.id)} variant="ghost" confirmText={`Delete "${e.name}"?`} disabled={readOnly}>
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
