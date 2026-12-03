import { money, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderReceiptProps } from "@/themes/slot-types";
import { HaloLossStamp } from "./loss-stamp";
import { HaloRing } from "./ring";

/** One order as its own small ring (net revenue carved by goods, shipping, fees and its ad share) and the steps behind it. */
export function HaloOrderReceipt({ store, currency, order, receipt }: OrderReceiptProps) {
  const cost = (id: string) => -receipt.lines.filter((l) => l.key === id || l.key.startsWith(`${id}:`)).reduce((n, l) => n + l.value, 0);
  const profit = receipt.profitAfterAds;
  const loss = profit < 0;
  const kept = receipt.netRevenue > 0 ? profit / receipt.netRevenue : null;
  return (
    <section aria-label="Order receipt" className="panel grid min-w-0 gap-6 px-5 pt-5 pb-5 sm:px-6 md:grid-cols-[220px_minmax(0,1fr)]">
      <div className="grid content-start justify-items-center gap-3">
        <p className="text-center text-[13px] leading-snug text-muted">
          <span className="block font-semibold text-fg">{store}</span>
          {shortDay(order.day, true)}
          {order.gateway ? `, ${order.gateway.replace(/_/g, " ")}` : null}
        </p>
        <HaloRing
          size={204}
          width={18}
          revenue={receipt.netRevenue}
          costs={[cost("cogs"), cost("shipping"), cost("fees"), cost("ads")]}
          currency={currency}
          label="Profit after ads"
          centerClass="text-[30px]"
          sub={
            kept === null ? null : (
              <span className={loss ? "text-loss" : "text-profit"}>
                {Math.abs(kept * 100).toFixed(1)}% {loss ? "lost" : "kept"}
              </span>
            )
          }
          ariaLabel={`Profit after ads ${money(profit, currency)} from ${money(receipt.netRevenue, currency)} net revenue`}
          value={profit}
        />
        {order.cancelled || order.test ? (
          <p className="halo-loss before:hidden">{order.cancelled ? "Cancelled: not counted" : "Test order: not counted"}</p>
        ) : (
          <HaloLossStamp amount={profit} currency={currency} label="Loss" />
        )}
      </div>

      <table className="w-full min-w-0 border-collapse text-[13.5px]">
        <caption className="sr-only">Order receipt</caption>
        <tbody>
          {receipt.lines.map((l) => {
            const subtotal = l.kind === "subtotal";
            const last = l.key === "profit";
            return (
              <tr key={l.key} className={cn("align-top", subtotal && "border-t border-[var(--border-strong)]")}>
                <th scope="row" className={cn("py-[7px] pr-4 text-left", subtotal ? "font-semibold text-fg" : "font-normal text-fg-2")}>
                  {l.label}
                  {l.detail ? <span className="block text-[12px] leading-snug font-normal text-muted">{l.detail}</span> : null}
                </th>
                <td
                  className={cn(
                    "py-[7px] text-right whitespace-nowrap tabular-nums",
                    subtotal ? "font-[650]" : "font-[520]",
                    last && (loss ? "text-loss" : "text-profit"),
                    last && "text-[17px]",
                  )}
                >
                  {money(l.value, currency, { cents: true })}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[12px] text-muted md:col-span-2">The ad share is that day&rsquo;s ad spend split evenly across its orders.</p>
    </section>
  );
}
