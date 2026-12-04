import { money, multiple, shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TodayHeroProps } from "@/themes/slot-types";
import { paceStatus, vsAverage } from "@/themes/shared/today-text";
import { NeedleDial } from "./instruments";

/** A row of LED segments: lit for the goal reached, the signal colour marks today on the calendar. */
function MonthStrip({ progress, monthShare, segments = 30 }: { progress: number; monthShare: number; segments?: number }) {
  const lit = Math.max(0, Math.min(segments, Math.round(progress * segments)));
  const at = Math.max(0, Math.min(segments - 1, Math.round(monthShare * segments) - 1));
  return (
    <div aria-hidden className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}>
      {Array.from({ length: segments }, (_, i) => (
        <i
          key={i}
          className="h-3 rounded-[2px]"
          style={{
            background: i < lit ? "var(--led)" : i === at ? "var(--signal)" : "var(--led-off)",
            opacity: i < lit ? 0.55 + (0.45 * (i + 1)) / Math.max(1, lit) : 1,
          }}
        />
      ))}
    </div>
  );
}

/** Today on the instrument: yesterday in dot-matrix, the month as an LED strip, a dial for the MER today's ads need. */
export function MeterTodayHero(p: TodayHeroProps) {
  const loss = p.netProfit < 0;
  const diff = vsAverage(p.netProfit, p.avg7);
  const m = p.month;
  const f = (v: number | null) => money(v, p.currency, { cents: false });
  return (
    <section aria-label="Today" className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_296px]">
      <div className="meter-screen grid min-w-0 gap-4 px-5 pt-4 pb-4 sm:px-7 sm:pt-5">
        <div className="meter-screen-text grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4">
          <div className="min-w-0">
            <p className="meter-mono meter-dim">kept yesterday, {shortDay(p.day)}</p>
            <p className="meter-dot mt-2 text-[44px] sm:text-[72px]" data-loss={loss ? "" : undefined} data-testid="today-kept">
              {f(p.netProfit)}
            </p>
          </div>
          <dl className="meter-mono meter-dim grid content-start justify-items-end gap-y-0.5 text-right">
            <dd className="meter-dot text-[20px] sm:text-[26px]" data-loss={diff !== null && diff < 0 ? "" : undefined}>
              {diff === null ? "--" : `${diff >= 0 ? "+" : "−"}${f(Math.abs(diff))}`}
            </dd>
            <dt className="mb-2">vs 7-day avg</dt>
            <dd className="meter-dot text-[20px] sm:text-[26px]">{f(p.today.netProfit)}</dd>
            <dt>today so far</dt>
          </dl>
        </div>
        <div className="meter-screen-text min-w-0">
          <div className="meter-mono meter-dim mb-1.5 flex flex-wrap justify-between gap-x-3">
            <span>
              {m.label}: {f(m.monthToDate)}
              {m.goal !== null ? ` of ${f(m.goal)}` : ""}
            </span>
            <span>
              day {m.elapsedDays}/{m.daysInMonth}
            </span>
          </div>
          <MonthStrip progress={m.goal === null ? 0 : (m.progress ?? 0)} monthShare={m.monthShare} />
          <p data-testid="today-pace" className={cn("meter-mono mt-2", m.status === "behind" ? "text-[var(--signal)]" : "meter-dim")}>
            {paceStatus(m, (n) => f(n))}
            {m.goal !== null && m.status !== "reached" ? ` need ${f(m.neededPerDay)}/day.` : ""}
          </p>
        </div>
      </div>

      <div className="meter-module flex min-w-0 flex-col px-4 pt-3.5 pb-3.5">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Return today&rsquo;s ads need</h2>
        <p className="meter-mono text-muted">mer at {f(p.returns.adBudget)}/day</p>
        <div className="mx-auto mt-2 w-full max-w-[190px] sm:max-w-[220px]">
          <NeedleDial value={p.returns.goal ?? p.returns.breakEven} breakEven={p.returns.breakEven} />
        </div>
        <div className="-mt-3 flex items-baseline justify-center gap-2">
          <span className="meter-readout text-[36px]">{multiple(p.returns.goal ?? p.returns.breakEven)}</span>
          <span className="meter-mono text-muted">{p.returns.goal !== null ? "for goal" : "break-even"}</span>
        </div>
        <p className="meter-mono mt-1 text-center text-muted">break-even {multiple(p.returns.breakEven)}</p>
      </div>
    </section>
  );
}
