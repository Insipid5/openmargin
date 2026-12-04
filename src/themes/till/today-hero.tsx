import { amount, multiple, receiptDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TodayHeroProps } from "@/themes/slot-types";
import { paceStatus, vsAverage } from "@/themes/shared/today-text";
import { TillLossStamp } from "./loss-stamp";
import { Barcode, Line, Paper, Rule } from "./paper";

/** A printed bar for the month: filled cells for the goal reached, a caret where the calendar is. */
function PaceBar({ progress, monthShare }: { progress: number; monthShare: number }) {
  const cells = 22;
  const filled = Math.max(0, Math.min(cells, Math.round(progress * cells)));
  const at = Math.max(0, Math.min(cells - 1, Math.round(monthShare * cells) - 1));
  return (
    <div aria-hidden className="my-1.5 font-mono text-[13px] leading-none tracking-[0.04em]">
      <div>
        [{"█".repeat(filled)}
        {"·".repeat(cells - filled)}]
      </div>
      <div className="rc-muted">{" ".repeat(at + 1)}^ today</div>
    </div>
  );
}

/** Today as a slip: yesterday's receipt, then the month against the goal, then the return today's ads need. */
export function TillTodayHero(p: TodayHeroProps) {
  const [revenue, ...costs] = p.lines;
  const loss = p.netProfit < 0;
  const diff = vsAverage(p.netProfit, p.avg7);
  const m = p.month;
  const fmt = (n: number) => amount(n, { cents: false });
  return (
    <section aria-label="Today" className="relative">
      <Paper className="px-5 pt-5 pb-4 uppercase sm:px-6">
        <div className="rc-head">
          <p className="rc-total text-[14px] tracking-[0.02em]">{p.store}</p>
          <p className="rc-muted">Yesterday &nbsp; {receiptDay(p.day)}</p>
        </div>
        <Rule />
        {revenue ? <Line label={revenue.label} value={amount(revenue.value)} sub={<span>&nbsp;&nbsp;{p.orders.toLocaleString("en-US")} orders</span>} /> : null}
        {costs.map((l) => (
          <Line key={l.label} label={l.label} value={amount(l.value)} />
        ))}
        <Rule />
        <Line label="Kept yesterday" value={amount(p.netProfit)} total tone={loss ? "loss" : undefined} />
        <p className={cn("rc-big mt-2 mb-1 text-[48px]", loss && "rc-loss")} data-testid="today-kept">
          {amount(p.netProfit, { cents: false })}
        </p>
        <p className="text-center normal-case">
          {diff === null ? (
            <span className="rc-muted">no 7-day history yet</span>
          ) : (
            <>
              <span className={cn("font-bold", diff >= 0 ? "rc-profit" : "rc-loss")}>
                {diff >= 0 ? "+" : "−"}
                {amount(Math.abs(diff), { cents: false })}
              </span>
              <span className="rc-muted"> vs 7-day average {amount(p.avg7, { cents: false })}</span>
            </>
          )}
        </p>
        <Line className="mt-1" tone="muted" label="Today so far" value={`${amount(p.today.netProfit, { cents: false })} · ${p.today.orders} orders`} />
        <Rule />
        <p className="rc-muted">{m.label}</p>
        <Line
          label="Kept this month"
          value={amount(m.monthToDate)}
          sub={
            <span>
              &nbsp;&nbsp;{m.elapsedDays} of {m.daysInMonth} days
            </span>
          }
        />
        {m.goal !== null ? (
          <>
            <Line label="Goal" value={amount(m.goal)} />
            <PaceBar progress={m.progress ?? 0} monthShare={m.monthShare} />
            <p data-testid="today-pace" className={cn("normal-case", m.status === "behind" ? "rc-loss" : m.status === "no-goal" ? "rc-muted" : "")}>
              {paceStatus(m, fmt)}
            </p>
            {m.status !== "reached" ? (
              <Line label="Need per day" value={amount(m.neededPerDay)} total tone={m.status === "behind" ? "loss" : undefined} />
            ) : null}
          </>
        ) : (
          <p className="normal-case rc-muted">{paceStatus(m, fmt)}</p>
        )}
        <Rule />
        <Line label="Ads need today" value={`${multiple(p.returns.breakEven).replace("×", "x")} break-even`} />
        {p.returns.goal !== null ? <Line label="For the goal" value={`${multiple(p.returns.goal).replace("×", "x")} MER`} /> : null}
        <Line tone="muted" label="At ad spend" value={`${amount(p.returns.adBudget, { cents: false })}/day`} />
        <Barcode seed={`today${p.day}`} bars={30} />
        {loss ? (
          <div className="pointer-events-none absolute top-[22%] right-2">
            <TillLossStamp amount={p.netProfit} currency={p.currency} label="Loss" className="text-[20px]" />
          </div>
        ) : null}
      </Paper>
    </section>
  );
}
