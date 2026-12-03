import { LtvCacChart } from "@/components/charts/ltv-cac-chart";
import { KpiGrid } from "@/components/kpi";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Info } from "@/components/ui/info";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { costSettings, dataStart, loadCustomerOrders, loadMonthlyAcquisition, loadPeriodFacts, requireStoreData, storeToday } from "@/lib/data";
import { integer, money, monthLabel, multiple, percent } from "@/lib/format";
import { cohortLtv, daysBetween, LTV_WINDOWS, ltvToCac, pctChange, ratio, summarize, type CohortRow } from "@/lib/metrics";
import { rangeFromParams, type SearchParams } from "@/lib/range";
import { requireViewer } from "@/lib/auth";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const range = await rangeFromParams(searchParams);
  const days = daysBetween(range.from, range.to);
  const [{ current, previous, settings }, customerOrders, acquisition, today, starts] = await Promise.all([
    loadPeriodFacts(range),
    loadCustomerOrders(),
    loadMonthlyAcquisition(),
    storeToday(),
    dataStart(),
  ]);
  const costs = costSettings(settings);
  const cur = summarize(current.orders, current.refunds, current.ads, costs, days);
  const prev = summarize(previous.orders, previous.refunds, previous.ads, costs, days);
  const cohorts = cohortLtv(customerOrders, today, starts.orders ?? undefined).slice(-12);
  const c = settings.currency;

  const withCac = cohorts.map((row) => {
    const a = acquisition.get(row.cohort);
    return { ...row, cac: a ? ratio(a.spend, a.newCustomers) : null };
  });
  const latest90 = [...withCac].reverse().find((r) => r.ltv[90] !== null);
  // Gross-margin LTV: 90-day revenue × what is left of each sale after COGS, shipping and fees.
  const marginRate = cur.contributionRateBeforeAds;
  const ltvMargin90 = latest90?.ltv[90] != null && marginRate !== null ? latest90.ltv[90] * marginRate : null;
  const returningShare = ratio(cur.returningOrders, cur.orders);
  const prevReturningShare = ratio(prev.returningOrders, prev.orders);

  return (
    <>
      <PageHeader
        title="Customers"
        description="Who is new, who comes back, and whether each customer earns back what it cost to acquire them."
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div className="grid gap-4">
        <KpiGrid
          items={[
            { label: "New customers", value: integer(cur.newCustomers), delta: pctChange(cur.newCustomers, prev.newCustomers) },
            {
              label: "Returning orders",
              value: percent(returningShare),
              delta: pctChange(returningShare, prevReturningShare),
              sub: `${integer(cur.returningOrders)} orders`,
            },
            { label: "Customer acquisition cost", value: money(cur.cac, c), delta: pctChange(cur.cac, prev.cac), goodWhen: "down", hint: "Ad spend ÷ first-time customers in the range." },
            {
              label: "90-day LTV:CAC",
              value: multiple(latest90 ? ltvToCac(ltvMargin90, latest90.cac) : null),
              hint: `Gross-margin LTV ÷ CAC for the latest cohort with 90 days of history: revenue per customer in their first 90 days × the margin left after COGS, shipping and fees (${percent(marginRate, 0)} in this range), ÷ what it cost to acquire them. Above 1× means customers pay back their acquisition cost in profit.`,
              sub: latest90 ? `${monthLabel(latest90.cohort)} cohort, revenue:CAC ${multiple(ltvToCac(latest90.ltv[90], latest90.cac))}` : "Needs 90 days of orders",
            },
          ]}
        />

        <Panel className="pb-4">
          <PanelHeader
            title="Acquisition cost vs first-month value"
            description="CAC is the month's ad spend ÷ customers whose first order was that month. Value is net revenue per customer in their first 30 days."
          />
          <LtvCacChart currency={c} data={withCac.filter((r) => r.ltv[30] !== null).map((r) => ({ cohort: r.cohort, ltv30: r.ltv[30], ltv90: r.ltv[90], cac: r.cac }))} />
        </Panel>

        <Panel>
          <PanelHeader
            title="Lifetime value by cohort"
            description="Average cumulative net revenue per customer (not profit), grouped by the month of their first order. Blank cells have not had enough time yet."
          />
          <CohortTable rows={withCac} currency={c} currentMonth={today.slice(0, 7)} />
        </Panel>
      </div>
    </>
  );
}

function CohortTable({ rows, currency, currentMonth }: { rows: (CohortRow & { cac: number | null })[]; currency: string; currentMonth: string }) {
  const max = Math.max(1, ...rows.flatMap((r) => LTV_WINDOWS.map((w) => r.ltv[w] ?? 0)));
  const min = Math.min(...rows.map((r) => r.firstOrderValue));
  // Sequential single-hue scale: stronger green = more value per customer.
  const shade = (v: number | null) =>
    v === null ? undefined : `color-mix(in srgb, var(--chart-profit) ${Math.round(8 + ((v - min) / Math.max(1, max - min)) * 44)}%, var(--surface))`;

  return (
    <div className="overflow-x-auto px-5 pb-5">
      <table className="w-full min-w-[720px] border-separate border-spacing-[3px] text-[13px]">
        <caption className="sr-only">Lifetime value by first-order cohort</caption>
        <thead>
          <tr className="text-muted label">
            <th scope="col" className="py-1.5 text-left font-medium">
              Cohort
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              Customers
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              CAC
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              First order
            </th>
            {LTV_WINDOWS.map((w) => (
              <th key={w} scope="col" className="py-1.5 text-right font-medium">
                {w}-day LTV
              </th>
            ))}
            <th scope="col" className="py-1.5 text-right font-medium">
              <span className="inline-flex items-center gap-1">
                Repeat rate
                <Info>Share of the cohort that ordered again within 90 days of their first order.</Info>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.cohort}>
              <th scope="row" className="py-1.5 pr-3 text-left font-medium whitespace-nowrap text-fg">
                {monthLabel(r.cohort)}
                {r.cohort === currentMonth ? <span className="ml-1.5 text-xs font-normal text-muted">to date</span> : null}
              </th>
              <td className="py-1.5 text-right text-fg-2 num">{integer(r.customers)}</td>
              <td className="py-1.5 text-right text-fg-2 num">{money(r.cac, currency)}</td>
              <td className="rounded-md px-3 py-1.5 text-right text-fg num" style={{ background: shade(r.firstOrderValue) }}>
                {money(r.firstOrderValue, currency)}
              </td>
              {LTV_WINDOWS.map((w) => (
                <td
                  key={w}
                  className="rounded-md px-3 py-1.5 text-right text-fg num"
                  style={{ background: shade(r.ltv[w]) ?? "var(--surface-2)" }}
                >
                  {r.ltv[w] === null ? <span className="text-muted">·</span> : money(r.ltv[w], currency)}
                </td>
              ))}
              <td className="py-1.5 text-right text-fg-2 num">{percent(r.repeatRate90)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
