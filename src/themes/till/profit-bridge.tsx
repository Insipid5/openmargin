import { amount, money, receiptDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProfitBridgeProps } from "@/themes/slot-types";
import { TillLossStamp } from "./loss-stamp";
import { Barcode, Paper } from "./paper";

const rule = "border-t-[1.5px] border-dashed border-[var(--paper-rule)]";

/** The profit bridge as a receipt of what moved: profit before, each effect, profit now. */
export function TillProfitBridge(p: ProfitBridgeProps) {
  const up = p.change.cents >= 0;
  return (
    <Paper className="w-full px-5 pt-5 pb-5 sm:px-7">
      <div className="rc-head">
        <p className="rc-total text-[14px] tracking-[0.02em]">What moved your profit</p>
        <p className="rc-muted">
          {receiptDay(p.from)} – {receiptDay(p.to)}
        </p>
        <p className="rc-muted">
          vs {receiptDay(p.previousFrom)} – {receiptDay(p.previousTo)}
        </p>
      </div>
      <hr className="rc-rule" />
      <table className="w-full border-collapse">
        <caption className="sr-only">Profit bridge</caption>
        <thead>
          <tr className="text-[10.5px] tracking-[0.04em] uppercase rc-muted">
            <th scope="col" className="pb-1 text-left font-normal">
              <span className="sr-only">Line</span>
            </th>
            <th scope="col" className="hidden pb-1 pl-3 text-right font-normal sm:table-cell">
              Before
            </th>
            <th scope="col" className="hidden pb-1 pl-3 text-right font-normal sm:table-cell">
              Now
            </th>
            <th scope="col" className="pb-1 pl-3 text-right font-normal">
              Effect on profit
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="rc-total">
            <th scope="row" className="py-1 text-left uppercase">
              Net profit before
            </th>
            <td colSpan={3} className="py-1 text-right">
              {amount(p.before)}
            </td>
          </tr>
          {p.steps.map((s) => (
            <tr key={s.key} className="align-top">
              <th scope="row" className="py-1 pr-2 text-left font-normal">
                <span className="uppercase">{s.label}</span>
                <span className="block text-[11px] leading-snug rc-muted sm:hidden">
                  {s.previousText} → {s.currentText}
                </span>
              </th>
              <td className="hidden py-1 pl-3 text-right whitespace-nowrap rc-muted sm:table-cell">{s.previousText}</td>
              <td className="hidden py-1 pl-3 text-right whitespace-nowrap rc-muted sm:table-cell">{s.currentText}</td>
              <td className={cn("py-1 pl-3 text-right font-bold whitespace-nowrap", s.cents < 0 ? "rc-loss" : s.cents > 0 ? "rc-profit" : "rc-muted")}>
                {s.cents > 0 ? "+" : ""}
                {amount(s.value)}
              </td>
            </tr>
          ))}
          <tr className="rc-total">
            <th scope="row" className={cn("pt-2.5 pb-1 text-left uppercase", rule)}>
              Net profit now
            </th>
            <td colSpan={2} className={cn("hidden pt-2.5 pb-1 pl-3 text-right font-normal sm:table-cell rc-muted", rule)}>
              change {up ? "+" : ""}
              {amount(p.change.value)}
            </td>
            <td className={cn("pt-2.5 pb-1 pl-3 text-right", rule, p.after < 0 && "rc-loss")} data-testid="bridge-total">
              {money(p.after, p.currency, { cents: true })}
            </td>
          </tr>
        </tbody>
      </table>
      <hr className="rc-rule" />
      <div className="relative">
        <p className="text-center uppercase rc-muted">{up ? "Profit went up by" : "Profit went down by"}</p>
        <p className={cn("rc-big mt-1 text-[52px]", !up && "rc-loss")}>
          {up ? "+" : "−"}
          {money(Math.abs(p.change.value), p.currency, { cents: false })}
        </p>
        <div className="pointer-events-none absolute -top-4 right-0">
          <TillLossStamp amount={p.after} currency={p.currency} label="Loss" className="text-[20px]" />
        </div>
      </div>
      <Barcode seed={`${p.from}-${p.to}-bridge`} />
    </Paper>
  );
}
