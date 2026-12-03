import { DataTable, type Column } from "@/components/data-table";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { requireViewer } from "@/lib/auth";
import Link from "next/link";
import { getSettings, listOrderRows, requireStoreData } from "@/lib/data";
import { integer } from "@/lib/format";
import { orderPath } from "@/lib/order-path";
import { param, rangeFromParams, type SearchParams } from "@/lib/range";
import { cn } from "@/lib/utils";

/** Orders per page. */
const ORDERS_PER_PAGE = 50;

export const metadata = { title: "Orders" };

const columns: Column[] = [
  { key: "name", label: "Order" },
  { key: "day", label: "Day" },
  { key: "netRevenue", label: "Net revenue", format: "moneyCents", hint: "After refunds, without tax: the same definition as Net revenue on the Overview" },
  { key: "grossRevenue", label: "Gross revenue", format: "moneyCents", hint: "Gross sales − discounts + shipping charged, without tax, before refunds" },
  { key: "refunds", label: "Refunds", format: "moneyCents", hint: "Every refund of this order (without tax), whenever it was made" },
  { key: "cogs", label: "COGS", format: "moneyCents" },
  { key: "shipping", label: "Shipping", format: "moneyCents" },
  { key: "fee", label: "Fees", format: "moneyCents" },
  {
    key: "contribution",
    label: "Before ads",
    format: "moneyCents",
    signed: true,
    hint: "Net revenue − COGS (less restocked refunds) − shipping − payment fee. Open an order for every line, refunds and its share of ad spend.",
  },
];

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireViewer();
  await requireStoreData();
  const range = await rangeFromParams(searchParams);
  const params = await searchParams;
  const lossesOnly = param(params, "view") === "losses";
  const requested = Math.max(1, Math.floor(Number(param(params, "page") ?? 1)) || 1);
  const [settings, first] = await Promise.all([getSettings(), listOrderRows(range, { limit: ORDERS_PER_PAGE, offset: (requested - 1) * ORDERS_PER_PAGE, lossesOnly })]);
  const pages = Math.max(1, Math.ceil(first.total / ORDERS_PER_PAGE));
  const page = Math.min(requested, pages);
  const { rows, total } = page === requested ? first : await listOrderRows(range, { limit: ORDERS_PER_PAGE, offset: (page - 1) * ORDERS_PER_PAGE, lossesOnly });
  const href = (over: { page?: number; view?: string | null }) => {
    const q = new URLSearchParams(range.preset ? { range: String(range.preset) } : { from: range.from, to: range.to });
    const view = over.view === undefined ? (lossesOnly ? "losses" : null) : over.view;
    if (view) q.set("view", view);
    if (over.page && over.page > 1) q.set("page", String(over.page));
    return `/orders?${q}`;
  };
  const from = total === 0 ? 0 : (page - 1) * ORDERS_PER_PAGE + 1;
  const to = Math.min(total, page * ORDERS_PER_PAGE);
  return (
    <>
      <PageHeader
        title="Orders"
        description="Every order with its own receipt: open one to see each line from gross sales to profit."
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <Panel>
        <PanelHeader
          title={lossesOnly ? "Orders that lost money before ads" : "Orders in this range"}
          description={total ? `Newest first. ${integer(from)}–${integer(to)} of ${integer(total)}.` : "Newest first."}
          actions={
            <nav aria-label="Which orders" className="flex gap-1 text-[13px]">
              <Link href={href({ view: null, page: 1 })} aria-current={!lossesOnly ? "page" : undefined} className={cn("rounded-md px-2.5 py-1", !lossesOnly ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg")}>
                All
              </Link>
              <Link href={href({ view: "losses", page: 1 })} aria-current={lossesOnly ? "page" : undefined} className={cn("rounded-md px-2.5 py-1", lossesOnly ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg")} data-orders-view="losses">
                Losses
              </Link>
            </nav>
          }
        />
        <DataTable
          caption="Orders"
          currency={settings.currency}
          columns={columns}
          initialSort={{ key: "day", dir: "desc" }}
          empty={lossesOnly ? "No order lost money before ads in this range." : "No orders in this range."}
          rows={rows.map((o) => ({
            id: o.id,
            name: o.name,
            day: o.day,
            netRevenue: o.netRevenue,
            grossRevenue: o.grossRevenue,
            refunds: o.refunds,
            cogs: o.cogs,
            shipping: o.shipping,
            fee: o.fee,
            contribution: o.contribution,
            href: orderPath(o.id),
          }))}
        />
        {pages > 1 ? (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-[13px]">
            {page > 1 ? (
              <Link href={href({ page: page - 1 })} rel="prev" className="font-medium text-fg hover:text-profit">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted" data-orders-page>
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Link href={href({ page: page + 1 })} rel="next" className="font-medium text-fg hover:text-profit">
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </Panel>
    </>
  );
}
