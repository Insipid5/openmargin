import { money, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProfitBridgeProps } from "@/themes/slot-types";

const HALF = 12;

/**
 * What moved net profit: the change on the dot-matrix screen, then one centre-zero
 * meter per effect. Segments light to the right in ink when profit went up because
 * of it, to the left in signal orange when it took profit away.
 */
export function MeterProfitBridge(p: ProfitBridgeProps) {
  const up = p.change.cents >= 0;
  const max = Math.max(1, ...p.steps.map((s) => Math.abs(s.value)));
  const m = (v: number, cents = false) => money(v, p.currency, { cents });
  return (
    <section aria-label="Profit bridge" className="grid min-w-0 gap-4">
      <div className="meter-screen px-5 pt-4 pb-5 sm:px-7">
        <p className="meter-mono meter-dim">
          {shortDay(p.from)} – {shortDay(p.to, true)} vs {shortDay(p.previousFrom)} – {shortDay(p.previousTo, true)}
        </p>
        <p className="meter-mono meter-dim mt-3">{up ? "profit went up by" : "profit went down by"}</p>
        <p className="meter-dot mt-1 text-[52px] sm:text-[68px]" data-loss={up ? undefined : ""}>
          {up ? "+" : "−"}
          {m(Math.abs(p.change.value))}
        </p>
        <dl className="meter-mono meter-dim mt-3 grid grid-cols-2 gap-x-6 sm:max-w-[360px]">
          <div>
            <dt>before</dt>
            <dd className="text-[14px] text-[var(--led)] num">{m(p.before, true)}</dd>
          </div>
          <div>
            <dt>now</dt>
            <dd className={cn("text-[14px] num", p.after < 0 ? "text-[var(--signal)]" : "text-[var(--led)]")} data-testid="bridge-total">
              {m(p.after, true)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="meter-module overflow-x-auto px-5 pt-2 pb-3">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">Profit bridge</caption>
          <thead>
            <tr className="meter-mono text-muted">
              <th scope="col" className="pt-1 pb-1.5 text-left font-normal">
                what moved
              </th>
              <th scope="col" className="hidden w-[42%] pt-1 pb-1.5 font-normal sm:table-cell">
                <span className="sr-only">Effect meter</span>
              </th>
              <th scope="col" className="pt-1 pb-1.5 pl-3 text-right font-normal">
                effect on profit
              </th>
            </tr>
          </thead>
          <tbody>
            {p.steps.map((s) => {
              const n = Math.round((Math.abs(s.value) / max) * HALF);
              return (
                <tr key={s.key} className="border-t border-[var(--border)] align-middle">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    {s.label}
                    <span className="meter-mono block leading-snug text-muted">
                      {s.previousText} → {s.currentText}
                    </span>
                  </th>
                  <td className="hidden py-2 sm:table-cell" aria-hidden>
                    <span className="meter-segs">
                      {Array.from({ length: HALF * 2 }, (_, i) => {
                        const left = i < HALF;
                        const lit = s.cents < 0 ? left && i >= HALF - n : s.cents > 0 ? !left && i < HALF + n : false;
                        return <i key={i} data-on={lit ? "" : undefined} style={lit && s.cents < 0 ? { background: "var(--signal)" } : undefined} />;
                      })}
                      <b style={{ left: "50%", background: "var(--fg)" }} />
                    </span>
                  </td>
                  <td className={cn("py-2 pl-3 text-right whitespace-nowrap num", s.cents < 0 ? "text-loss" : s.cents > 0 ? "font-semibold" : "text-muted")}>
                    {s.cents > 0 ? "+" : ""}
                    {m(s.cents === 0 ? 0 : s.value, true)}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-[var(--border-strong)]">
              <th scope="row" className="pt-2.5 text-left font-semibold">
                Net profit now
              </th>
              <td className="hidden sm:table-cell" />
              <td className={cn("pt-2.5 text-right font-semibold num", p.after < 0 && "text-loss")}>{m(p.after, true)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
