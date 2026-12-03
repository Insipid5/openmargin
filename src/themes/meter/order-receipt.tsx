import { money, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderReceiptProps } from "@/themes/slot-types";
import { MeterLossStamp } from "./loss-stamp";

/** One order on the instrument: profit after ads on the dot-matrix screen, then every step as an engraved spec list. */
export function MeterOrderReceipt({ store, currency, order, receipt }: OrderReceiptProps) {
  const profit = receipt.profitAfterAds;
  const loss = profit < 0;
  const kept = receipt.netRevenue > 0 ? profit / receipt.netRevenue : null;
  return (
    <section aria-label="Order receipt" className="grid min-w-0 gap-4">
      <div className="meter-screen px-5 pt-4 pb-5 sm:px-7">
        <div className="meter-mono meter-dim flex flex-wrap justify-between gap-x-4">
          <span>
            {store}, order {order.name}
          </span>
          <span>
            {shortDay(order.day, true)}
            {order.gateway ? `, ${order.gateway.replace(/_/g, " ")}` : null}
          </span>
        </div>
        <p className="meter-mono meter-dim mt-3">profit after ads</p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <p className="meter-dot text-[52px] sm:text-[72px]" data-loss={loss ? "" : undefined}>
            {money(profit, currency, { cents: true })}
          </p>
          <p className="meter-mono meter-dim pb-1 text-right">
            {kept === null ? null : (
              <>
                <span className="meter-dot block text-[26px]" data-loss={loss ? "" : undefined}>
                  {(kept * 100).toFixed(1)}%
                </span>
                of net revenue
              </>
            )}
          </p>
        </div>
        {order.cancelled || order.test ? (
          <p className="meter-loss mt-2">{order.cancelled ? "cancelled: not counted" : "test order: not counted"}</p>
        ) : loss ? (
          <p className="mt-2">
            <MeterLossStamp amount={profit} currency={currency} label="Loss" />
          </p>
        ) : null}
      </div>

      <div className="meter-module overflow-x-auto px-5 pt-2 pb-3">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">Order receipt</caption>
          <tbody>
            {receipt.lines.map((l) => {
              const subtotal = l.kind === "subtotal";
              const last = l.key === "profit";
              return (
                <tr key={l.key} className={cn("align-top", subtotal ? "border-t-2 border-[var(--border-strong)]" : "border-t border-[var(--border)]")}>
                  <th scope="row" className={cn("py-2 pr-4 text-left", subtotal ? "font-semibold" : "font-normal text-fg-2")}>
                    {l.label}
                    {l.detail ? <span className="meter-mono block leading-snug font-normal text-muted">{l.detail}</span> : null}
                  </th>
                  <td className={cn("py-2 text-right whitespace-nowrap num", subtotal && "font-semibold", last && loss && "text-loss")}>{money(l.value, currency, { cents: true })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="meter-mono mt-2 text-muted">the ad share is that day&rsquo;s ad spend split evenly across its orders.</p>
      </div>
    </section>
  );
}
