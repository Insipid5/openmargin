import { money, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProfitBridgeProps } from "@/themes/slot-types";

/**
 * What moved net profit, as lit bars from a centre line: jade to the right for
 * what added profit, coral to the left for what took it away.
 */
export function HaloProfitBridge(p: ProfitBridgeProps) {
  const up = p.change.cents >= 0;
  const max = Math.max(1, ...p.steps.map((s) => Math.abs(s.value)));
  const m = (v: number, cents = false) => money(v, p.currency, { cents });
  return (
    <section aria-label="Profit bridge" className="panel min-w-0 px-5 pt-5 pb-4 sm:px-6">
      <p className="text-[13px] text-muted">
        {shortDay(p.from)} – {shortDay(p.to, true)} against {shortDay(p.previousFrom)} – {shortDay(p.previousTo, true)}
      </p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[13px] text-fg-2">{up ? "Profit went up by" : "Profit went down by"}</p>
          <p className={cn("halo-figure text-[46px] leading-none", up ? "text-profit" : "text-loss")}>
            {up ? "+" : "−"}
            {m(Math.abs(p.change.value))}
          </p>
        </div>
        <dl className="grid grid-flow-col grid-rows-2 gap-x-6 text-[13px]">
          <dt className="text-muted">Before</dt>
          <dd className="font-semibold tabular-nums">{m(p.before, true)}</dd>
          <dt className="text-muted">Now</dt>
          <dd className={cn("font-semibold tabular-nums", p.after < 0 && "text-loss")} data-testid="bridge-total">
            {m(p.after, true)}
          </dd>
        </dl>
      </div>

      <table className="mt-5 w-full border-collapse text-[13.5px]">
        <caption className="sr-only">Profit bridge</caption>
        <thead>
          <tr className="text-[12px] text-muted">
            <th scope="col" className="pb-1.5 text-left font-normal">
              What moved
            </th>
            <th scope="col" className="hidden w-[40%] pb-1.5 font-normal sm:table-cell">
              <span className="sr-only">Effect bar</span>
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              Effect on profit
            </th>
          </tr>
        </thead>
        <tbody>
          {p.steps.map((s) => {
            const w = `${(Math.abs(s.value) / max) * 50}%`;
            return (
              <tr key={s.key} className="border-t border-[var(--border)] align-middle">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="text-fg">{s.label}</span>
                  <span className="block text-[12px] leading-snug text-muted">
                    {s.previousText} → {s.currentText}
                  </span>
                </th>
                <td className="hidden py-2 sm:table-cell" aria-hidden>
                  <span className="relative block h-2">
                    <span className="absolute -inset-y-1 left-1/2 w-px bg-[var(--border-strong)]" />
                    {s.cents !== 0 ? (
                      <span
                        className="absolute inset-y-0 rounded-full"
                        style={
                          s.cents > 0
                            ? {
                                left: "50%",
                                width: w,
                                background: "linear-gradient(90deg, var(--chart-profit), var(--chart-profit-hi))",
                                boxShadow: "0 0 10px color-mix(in srgb, var(--chart-profit) 45%, transparent)",
                              }
                            : { right: "50%", width: w, background: "var(--chart-loss)" }
                        }
                      />
                    ) : null}
                  </span>
                </td>
                <td
                  className={cn(
                    "py-2 pl-3 text-right font-semibold whitespace-nowrap tabular-nums",
                    s.cents < 0 ? "text-loss" : s.cents > 0 ? "text-profit" : "text-muted",
                  )}
                >
                  {s.cents > 0 ? "+" : ""}
                  {m(s.cents === 0 ? 0 : s.value, true)}
                </td>
              </tr>
            );
          })}
          <tr className="border-t border-[var(--border-strong)]">
            <th scope="row" className="pt-2.5 text-left font-semibold">
              Net profit now
            </th>
            <td className="hidden sm:table-cell" />
            <td className={cn("pt-2.5 text-right font-[650] tabular-nums", p.after < 0 && "text-loss")}>{m(p.after, true)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
