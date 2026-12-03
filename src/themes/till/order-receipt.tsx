import { amount, money, receiptDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderReceiptProps } from "@/themes/slot-types";
import { TillLossStamp } from "./loss-stamp";
import { Barcode, Paper } from "./paper";

/** One order as a literal till receipt: every step from gross sales to profit, with the rule behind each figure. */
export function TillOrderReceipt({ store, currency, order, receipt }: OrderReceiptProps) {
  const profit = receipt.profitAfterAds;
  return (
    <Paper className="mx-auto w-full max-w-[480px] px-5 pt-5 pb-5 sm:px-7">
      <div className="rc-head">
        <p className="rc-total text-[14px] tracking-[0.02em]">{store}</p>
        <p className="rc-muted">Order {order.name}</p>
        <p className="rc-muted">
          {receiptDay(order.day)}
          {order.gateway ? <> &nbsp; {order.gateway.replace(/_/g, " ")}</> : null}
        </p>
        {order.cancelled || order.test ? (
          <p className="mt-1 font-bold rc-loss">{order.cancelled ? "Cancelled: not counted" : "Test order: not counted"}</p>
        ) : null}
      </div>
      <hr className="rc-rule" />
      <table className="w-full border-collapse">
        <caption className="sr-only">Order receipt</caption>
        <tbody>
          {receipt.lines.map((l, i) => {
            const subtotal = l.kind === "subtotal";
            const last = i === receipt.lines.length - 1;
            return (
              <tr key={l.key} className={cn("align-top", subtotal && "rc-total", subtotal && !last && "[&>*]:pb-2")}>
                <th scope="row" className={cn("pr-3 text-left font-[inherit]", subtotal ? "pt-2.5 uppercase" : "pt-1", subtotal && "border-t-[1.5px] border-dashed border-[var(--paper-rule)]")}>
                  <span className="uppercase">{l.label}</span>
                  {l.detail ? <span className="block text-[11px] leading-snug font-normal normal-case rc-muted">{l.detail}</span> : null}
                </th>
                <td
                  className={cn(
                    "text-right whitespace-nowrap",
                    subtotal ? "pt-2.5 border-t-[1.5px] border-dashed border-[var(--paper-rule)]" : "pt-1",
                    subtotal && l.value < 0 && "rc-loss",
                  )}
                >
                  {amount(l.value)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <hr className="rc-rule" />
      <div className="relative">
        <p className="text-center uppercase rc-muted">Profit after ads</p>
        <p className={cn("rc-big mt-1 text-[48px]", profit < 0 && "rc-loss")}>{money(profit, currency, { cents: true })}</p>
        <p className="mt-1 text-center text-[11px] rc-muted">Before fixed costs. Ad spend is this order&rsquo;s share of the day.</p>
        <div className="pointer-events-none absolute -top-3 right-0">
          <TillLossStamp amount={profit} currency={currency} label="Loss" className="text-[20px]" />
        </div>
      </div>
      <Barcode seed={order.id} />
      <p className="mt-1.5 text-center text-[10.5px] tracking-[0.2em] rc-muted">{order.id.split("/").pop()}</p>
    </Paper>
  );
}
