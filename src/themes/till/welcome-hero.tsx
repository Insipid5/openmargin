import type { ReactNode } from "react";
import { Barcode, Line, Paper, Rule } from "./paper";

/** Headline and a sample receipt (round example numbers), on the Klein-blue band the page provides. */
export function TillWelcomeHero({ title, intro }: { title: string; intro: ReactNode }) {
  const rows: [string, string][] = [
    ["Net revenue", "165,000.00"],
    ["Cost of goods", "−64,000.00"],
    ["Shipping+fulfil", "−16,500.00"],
    ["Payment fees", "−6,500.00"],
    ["Meta ads", "−51,000.00"],
    ["Fixed costs", "−11,500.00"],
  ];
  return (
    <section className="overflow-hidden">
      <div className="mx-auto grid max-w-[1120px] items-end gap-8 px-6 pt-8 lg:grid-cols-[1fr_340px] lg:pt-12">
        <div className="pb-10 lg:pb-14">
          <h1 className="max-w-[15ch] text-[46px] leading-[0.94] text-balance display sm:text-[76px]">{title}</h1>
          <div className="mt-5 max-w-[52ch] text-[15px] leading-relaxed text-[var(--nav-muted)]">{intro}</div>
        </div>
        <div aria-hidden className="relative mx-auto -mb-px max-h-[400px] w-full max-w-[340px] self-end overflow-hidden px-3 pt-0">
          <div className="relative z-10 -mx-3 h-3 rounded-full bg-black/35" />
          <Paper edge="bottom" className="-mb-14 px-5 pt-4 pb-16 uppercase">
            <p className="text-center rc-total">Your store</p>
            <p className="text-center rc-muted">Example receipt &nbsp; 30 days</p>
            <Rule />
            {rows.map(([k, v]) => (
              <Line key={k} label={k} value={v} />
            ))}
            <Rule />
            <Line label="Net profit" value="15,500.00" total />
            <p className="rc-big mt-2 text-[44px]">$15,500</p>
            <Barcode seed="welcome" bars={34} />
          </Paper>
        </div>
      </div>
    </section>
  );
}
