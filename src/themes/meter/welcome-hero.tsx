import type { ReactNode } from "react";
import { LedMatrix, NeedleDial } from "./instruments";

/** Example days for the illustration: a month that builds into a strong last week, with one loss day. */
const EXAMPLE = [180, 240, 120, 310, 260, 90, 340, 380, 150, -120, 290, 420, 360, 210, 470, 520, 300, 410, 560, 480, 610, 350, 640, 700, 590, 820, 760, 690, 880, 940].map((v, i) => ({
  day: `2026-11-${String(i + 1).padStart(2, "0")}`,
  netProfit: v,
}));

/** Headline and the OM-1: OpenMargin drawn as an aluminium profit meter, with round example numbers. */
export function MeterWelcomeHero({ title, intro }: { title: string; intro: ReactNode }) {
  return (
    <section className="overflow-hidden">
      <div className="mx-auto grid max-w-[1120px] items-center gap-10 px-6 pt-10 pb-14 lg:grid-cols-[1fr_520px] lg:pt-14 lg:pb-16">
        <div>
          <h1 className="max-w-[15ch] text-[44px] leading-[0.98] text-balance display sm:text-[66px]">{title}</h1>
          <div className="mt-5 max-w-[52ch] text-[15.5px] leading-relaxed text-fg-2">{intro}</div>
        </div>
        <Device />
      </div>
    </section>
  );
}

function Device() {
  return (
    <div aria-hidden className="meter-device mx-auto w-full max-w-[520px] px-4 pt-3.5 pb-4 sm:px-5" data-boot>
      <div className="meter-mono flex items-center gap-4 px-1 text-muted">
        <span>om-1 profit meter</span>
        <span className="ml-auto">your store</span>
        <i className="size-2 rounded-full bg-[var(--fg)] shadow-[0_0_8px_light-dark(transparent,rgb(243_242_234/0.7))]" />
      </div>
      <div className="meter-screen mt-2 grid grid-cols-[minmax(0,1fr)_auto] px-5 pt-3.5 pb-3.5">
        <div className="min-w-0">
          <p className="meter-mono meter-dim">net profit, last 30 days</p>
          <p className="meter-dot mt-1.5 text-[46px] sm:text-[60px]">$15,500</p>
        </div>
        <p className="meter-mono meter-dim text-right">
          <span className="meter-dot block text-[24px]">9.4%</span>
          margin
        </p>
        <div className="col-span-2 mt-3">
          <LedMatrix daily={EXAMPLE} rows={5} label="Example daily profit" />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-[132px_minmax(0,1fr)_64px] items-center gap-4 sm:grid-cols-[150px_96px_minmax(0,1fr)_64px]">
        <div className="meter-module grid justify-items-center px-3 pt-2 pb-2">
          <NeedleDial value={3.24} breakEven={2.1} size={150} />
          <span className="meter-mono -mt-1 text-muted">mer 3.24×</span>
        </div>
        <div className="hidden justify-items-center gap-1 sm:grid">
          <Knob />
          <span className="meter-mono text-muted">range</span>
        </div>
        <div className="meter-grille">
          {Array.from({ length: 40 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <div className="grid justify-items-center gap-2">
          <b className="block size-14 rounded-[15px] bg-[linear-gradient(180deg,var(--key),var(--alu-2))] shadow-[var(--rim)]" />
          <span className="meter-mono text-muted">sync</span>
        </div>
      </div>
    </div>
  );
}

function Knob() {
  const s = 52;
  const labels = ["7d", "30d", "90d"];
  const pos = 1;
  const a = (i: number) => -60 + i * 60;
  const pt = (r: number, deg: number) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)] as const;
  return (
    <svg viewBox={`${-s * 0.95} ${-s * 0.8} ${s * 1.9} ${s * 1.45}`} width={s * 1.9} height={s * 1.45}>
      {labels.map((l, i) => {
        const [x, y] = pt(s * 0.7, a(i));
        return (
          <text key={l} x={x} y={y + 3} textAnchor="middle" fontFamily="var(--font-num)" fontSize={s * 0.18} fill={i === pos ? "var(--fg)" : "var(--muted)"}>
            {l}
          </text>
        );
      })}
      <circle r={s * 0.44} fill="var(--key)" stroke="rgb(0 0 0 / 0.14)" />
      {Array.from({ length: 48 }, (_, k) => {
        const [x0, y0] = pt(s * 0.44, k * 7.5);
        const [x1, y1] = pt(s * 0.4, k * 7.5);
        return <line key={k} x1={x0} y1={y0} x2={x1} y2={y1} stroke="rgb(0 0 0 / 0.18)" />;
      })}
      <circle r={s * 0.32} fill="var(--alu)" />
      <line x1={0} y1={0} x2={pt(s * 0.26, a(pos))[0]} y2={pt(s * 0.26, a(pos))[1]} stroke="var(--fg)" strokeWidth={s * 0.06} strokeLinecap="round" />
    </svg>
  );
}
