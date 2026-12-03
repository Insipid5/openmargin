import Link from "next/link";
import { DataTable, type Column } from "@/components/data-table";
import { KpiGrid } from "@/components/kpi";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { costSettings, getSettings, loadLineFacts, loadPeriodFacts, requireStoreData } from "@/lib/data";
import { integer, money, percent } from "@/lib/format";
import { daysBetween, netSalesBridge, pctChange, previousRange, productProfit, ratio, summarize, type ProductStats } from "@/lib/metrics";
import { rangeFromParams, type SearchParams } from "@/lib/range";
import { requireViewer } from "@/lib/auth";

export const metadata = { title: "Products" };

const columns: Column[] = [
  { key: "title", label: "Product" },
  { key: "units", label: "Units", format: "int", hint: "Units sold minus units refunded" },
  { key: "netSales", label: "Net sales", format: "money", hint: "Line revenue after discounts, without tax, before refunds and without shipping" },
  { key: "refunds", label: "Refunds", format: "money" },
  { key: "refundRate", label: "Refund rate", format: "percent", hint: "Units refunded ÷ units sold" },
  { key: "cogs", label: "COGS", format: "money" },
  { key: "grossProfit", label: "Gross profit", format: "money", signed: true },
  { key: "margin", label: "Margin", format: "percent" },
  {
    key: "breakEvenRoas",
    label: "Break-even ROAS",
    format: "multiple",
    hint: "Net sales after refunds ÷ (gross profit − this product's share of shipping and payment fees). Ads selling this product below this ROAS lose money.",
  },
  { key: "maxCpa", label: "Max CPA", format: "moneyCents", hint: "Gross profit − share of shipping and fees, per order containing the product: the most one such order can cost to acquire." },
];

function totals(rows: ProductStats[]) {
  const sum = (k: "units" | "netSales" | "refunds" | "cogs" | "grossProfit") => rows.reduce((s, r) => s + r[k], 0);
  const netSales = sum("netSales"),
    refunds = sum("refunds");
  return { units: sum("units"), netSales, refunds, grossProfit: sum("grossProfit"), margin: ratio(sum("grossProfit"), netSales - refunds) };
}

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const range = await rangeFromParams(searchParams);
  const [settings, lines, prevLines, period] = await Promise.all([getSettings(), loadLineFacts(range), loadLineFacts(previousRange(range)), loadPeriodFacts(range)]);
  const rows = productProfit(lines);
  const cur = totals(rows);
  const prev = totals(productProfit(prevLines));
  const c = settings.currency;
  // The Overview's net revenue for the same days, and the steps from net product sales to it.
  const overview = summarize(period.current.orders, period.current.refunds, period.current.ads, costSettings(period.settings), daysBetween(range.from, range.to));
  const bridge = netSalesBridge({ netSales: cur.netSales, refundsIssued: overview.refunds, shippingCharged: overview.shippingRevenue, netRevenue: overview.netRevenue });
  const salesHint =
    `Line revenue after discounts, without tax, of the orders placed in this range: before refunds and without shipping. ` +
    `Overview net revenue ${money(bridge.netRevenue, c)} = these sales − refunds issued in the range (${money(bridge.refundsIssued, c)}) + shipping charged (${money(bridge.shippingCharged, c)})` +
    (Math.abs(bridge.other) >= 0.5 ? ` ${bridge.other < 0 ? "−" : "+"} ${money(Math.abs(bridge.other), c)} from orders without product lines.` : ".");

  return (
    <>
      <PageHeader
        title="Products"
        description={
          <>
            Profit, break-even ROAS and max CPA per product and variant, for orders placed in this range. COGS is the unit cost valid on the order day from the{" "}
            <Link href="/cogs" className="text-profit hover:underline">
              COGS ledger
            </Link>
            ; variants without any cost use your default COGS of {settings.defaultCogsPercent}%.
          </>
        }
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div className="grid gap-4">
        <KpiGrid
          items={[
            { label: "Units sold", value: integer(cur.units), delta: pctChange(cur.units, prev.units) },
            { label: "Net product sales", value: money(cur.netSales, c), delta: pctChange(cur.netSales, prev.netSales), hint: salesHint, sub: `Overview net revenue ${money(bridge.netRevenue, c, { cents: false })}` },
            { label: "Gross profit", value: money(cur.grossProfit, c), delta: pctChange(cur.grossProfit, prev.grossProfit) },
            {
              label: "Refunded",
              value: money(cur.refunds, c),
              delta: pctChange(cur.refunds, prev.refunds),
              goodWhen: "down",
              hint: "Refunds on orders placed in this range, whenever they were issued. The overview counts refunds on the day they were issued, so the two can differ.",
              sub: `${percent(ratio(cur.refunds, cur.netSales))} of sales`,
            },
          ]}
        />
        <Panel>
          <PanelHeader title="Profit by product" description="Expand a product to see its variants. Click a column to sort." />
          <DataTable
            caption="Profit by product"
            currency={c}
            columns={columns}
            initialSort={{ key: "grossProfit", dir: "desc" }}
            empty="No orders in this range."
            rows={rows.map((p) => ({
              ...p,
              variants: undefined,
              children: p.variants.length > 1 ? p.variants.map((v) => ({ ...v, variants: undefined, id: `${p.id}/${v.id}` })) : undefined,
            }))}
          />
        </Panel>
      </div>
    </>
  );
}
