import { money, multiple } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TodayHeroProps } from "@/themes/slot-types";
import { paceStatus, vsAverage } from "@/themes/shared/today-text";
import { HaloRing } from "./ring";

/** A thin glass ring for the month: the jade arc is the goal reached, the tick is how much of the month is gone. */
function GoalRing({
  progress,
  monthShare,
  size = 168,
  label,
  value,
}: {
  progress: number | null;
  monthShare: number;
  size?: number;
  label: string;
  value: string;
}) {
  const w = 12;
  const r = (size - w) / 2 - 2;
  const C = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, progress ?? 0)) * C;
  const tick = monthShare * 2 * Math.PI;
  const cx = size / 2;
  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden overflow="visible">
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--halo-track)" strokeWidth={w} />
        <circle
          cx={cx}
          cy={cx}
          r={r}
          fill="none"
          stroke="var(--chart-profit)"
          strokeWidth={w}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${C * 2}`}
          transform={`rotate(-90 ${cx} ${cx})`}
          visibility={filled > 0.5 ? "visible" : "hidden"}
        />
        <line
          x1={cx + (r - w) * Math.sin(tick)}
          y1={cx - (r - w) * Math.cos(tick)}
          x2={cx + (r + w) * Math.sin(tick)}
          y2={cx - (r + w) * Math.cos(tick)}
          stroke="var(--fg)"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center px-6 text-center">
        <div className="text-[12px] leading-tight text-muted">{label}</div>
        <div className="halo-figure mt-0.5 text-[24px] leading-none text-fg">{value}</div>
      </div>
    </div>
  );
}

/** Today in glass: yesterday's profit ring, the month's goal ring, and the return today's ads need. */
export function HaloTodayHero(p: TodayHeroProps) {
  const [revenue, ...costs] = p.lines;
  const loss = p.netProfit < 0;
  const diff = vsAverage(p.netProfit, p.avg7);
  const m = p.month;
  const f = (v: number | null) => money(v, p.currency, { cents: false });
  return (
    <section aria-label="Today" className="panel grid min-w-0 gap-0 md:grid-cols-2 lg:rounded-[28px]">
      <div className="grid justify-items-center gap-3 border-b border-[var(--border)] px-5 pt-6 pb-5 md:border-r md:border-b-0">
        <HaloRing
          size={220}
          width={21}
          revenue={revenue?.value ?? 0}
          costs={costs.map((c) => -c.value)}
          currency={p.currency}
          label="Kept yesterday"
          sub={<span className="text-muted">{p.orders.toLocaleString("en-US")} orders</span>}
          ariaLabel={`Kept yesterday ${f(p.netProfit)} of ${f(revenue?.value ?? 0)} net revenue`}
          value={p.netProfit}
        />
        <p className="text-center text-[12.5px] text-muted" data-testid="today-kept">
          <span className={cn("font-semibold", diff === null ? "" : diff >= 0 ? "text-profit" : "text-loss")}>
            {diff === null ? "No 7-day history yet" : `${diff >= 0 ? "+" : "−"}${f(Math.abs(diff))}`}
          </span>
          {diff === null ? null : <> vs the 7-day average of {f(p.avg7)}</>}
          <span className="block">
            Today so far {f(p.today.netProfit)} · {p.today.orders} orders
          </span>
        </p>
        {loss ? <p className="text-[12.5px] font-semibold text-loss">Yesterday lost money.</p> : null}
      </div>

      <div className="grid content-start gap-4 px-5 pt-6 pb-5">
        <div className="flex flex-wrap items-center justify-center gap-5 sm:justify-start">
          <GoalRing
            progress={m.progress}
            monthShare={m.monthShare}
            label={m.goal === null ? m.label : `of ${f(m.goal)}`}
            value={m.goal === null ? f(m.monthToDate) : `${Math.round((m.progress ?? 0) * 100)}%`}
          />
          <dl className="grid min-w-0 flex-1 gap-1.5 text-[13.5px]">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-2">Kept this month</dt>
              <dd className="font-[620] tabular-nums">{f(m.monthToDate)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-2">Days gone</dt>
              <dd className="tabular-nums">
                {m.elapsedDays} of {m.daysInMonth}
              </dd>
            </div>
            {m.goal !== null && m.status !== "reached" ? (
              <div className="flex justify-between gap-3 border-t border-[var(--border)] pt-1.5">
                <dt className="font-semibold">Need per day</dt>
                <dd className={cn("font-[650] tabular-nums", m.status === "behind" && "text-loss")}>{f(m.neededPerDay)}</dd>
              </div>
            ) : null}
          </dl>
        </div>
        <p data-testid="today-pace" className={cn("text-center text-[13px] sm:text-left", m.status === "behind" ? "text-loss" : "text-muted")}>
          {paceStatus(m, (n) => f(n))}
        </p>
        <div className="halo-note grid grid-cols-2 gap-3 px-4 py-3 text-[13px]">
          <div>
            <p className="text-muted">Break-even MER today</p>
            <p className="halo-figure text-[22px]">{multiple(p.returns.breakEven)}</p>
          </div>
          <div>
            <p className="text-muted">MER for the goal</p>
            <p className="halo-figure text-[22px]">{multiple(p.returns.goal)}</p>
          </div>
          <p className="col-span-2 text-[12px] text-muted">At {f(p.returns.adBudget)} of ads a day (the last 7 days&rsquo; average).</p>
        </div>
      </div>
    </section>
  );
}
