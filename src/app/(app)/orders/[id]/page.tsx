import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderJourney } from "@/components/order-journey";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { loadOrderJourney } from "@/lib/attribution/data";
import { requireViewer } from "@/lib/auth";
import { costSettings, loadOrderReceiptData, storeName } from "@/lib/data";
import { money } from "@/lib/format";
import { orderReceipt } from "@/lib/metrics";
import { orderIdFromParam } from "@/lib/order-path";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Order receipt" };

export default async function OrderReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireViewer();
  const { id } = await params;
  const orderId = orderIdFromParam(id);
  const [data, store, { OrderReceipt }] = await Promise.all([loadOrderReceiptData(orderId), storeName(), themeSlots()]);
  if (!data) notFound();
  const { journey, lookbackDays } = await loadOrderJourney(orderId);
  const { order, items, refunds, day, settings } = data;
  const receipt = orderReceipt(order, items, refunds, costSettings(settings), day);
  const c = settings.currency;
  // What Shopify's order total holds beyond sales, shipping and tax (tips, duties, gift cards).
  const shopifyExtra = order.totalPrice - (order.grossSales - order.discounts + order.shippingCharged + (order.taxesIncluded ? 0 : order.taxes));

  return (
    <>
      <PageHeader
        title={`Order ${order.name}`}
        description={`Placed ${order.day}${order.cancelledAt ? " · cancelled, left out of every report" : ""}${order.test ? " · test order, left out of every report" : ""}. Every step from gross sales to profit, with the rule behind each number.`}
        actions={
          <Link href="/orders" className="text-[13px] font-medium text-profit hover:underline">
            All orders
          </Link>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <OrderReceipt
          store={store}
          currency={c}
          order={{ id: order.id, name: order.name, day: order.day, cancelled: Boolean(order.cancelledAt), test: Boolean(order.test), gateway: order.gateway, shippingMethod: order.shippingMethod }}
          receipt={receipt}
        />
        <Panel>
          <PanelHeader title="Order facts" description="Refunds count against this order whenever they were issued. Fixed costs are not split per order." />
          <dl className="grid px-5 pb-4 text-[13px]">
            {[
              ["Shopify total", money(order.totalPrice, c, { cents: true })],
              ...(Math.abs(shopifyExtra) >= 0.01 ? [["Not revenue (tips, duties, gift cards)", money(shopifyExtra, c, { cents: true })]] : []),
              ["Tax", `${money(order.taxes, c, { cents: true })}${order.taxesIncluded ? " (included in prices)" : ""}`],
              ["Payment gateway", order.gateway ?? "—"],
              ["Shipping method", order.shippingMethod ?? "—"],
              ["Carrier", order.carrier ?? "—"],
              ["Ship-to country", order.country ?? "—"],
              ["Weight", order.weightGrams === null ? "—" : `${(order.weightGrams / 1000).toFixed(2)} kg`],
              ["Sales channel", order.channel ?? "—"],
              ["Status", order.financialStatus ?? "—"],
              ["Ad spend that day", money(day.adSpend, c, { cents: true })],
              ["Orders that day", String(day.orders)],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-2 rule-t">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right text-[12.5px] num">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
      <div className="mt-6">
        <OrderJourney journey={journey} lookbackDays={lookbackDays} currency={c} timezone={settings.timezone} />
      </div>
    </>
  );
}
