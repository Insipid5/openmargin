import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * Meter's instruments, drawn as plain SVG on the server: the LED matrix (daily profit),
 * the needle dial (MER against break-even) and the mark. Animation is CSS only and
 * runs inside an element marked [data-boot] (see meter.css).
 */

/** Groups days into at most `max` columns so dots stay dots on long ranges. */
export function ledColumns(daily: { day: string; netProfit: number }[], max = 45) {
  if (daily.length <= max) return daily.map((d) => ({ from: d.day, to: d.day, value: d.netProfit }));
  const size = Math.ceil(daily.length / max);
  const out: { from: string; to: string; value: number }[] = [];
  for (let i = 0; i < daily.length; i += size) {
    const chunk = daily.slice(i, i + size);
    out.push({ from: chunk[0]!.day, to: chunk[chunk.length - 1]!.day, value: chunk.reduce((n, d) => n + d.netProfit, 0) });
  }
  return out;
}

/** Number of lit dots (0..rows) for a profitable column; loss columns light one signal dot instead. */
export function ledLevel(value: number, max: number, rows: number) {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.max(1, Math.min(rows, Math.round((value / max) * rows)));
}

export function LedMatrix({
  daily,
  rows = 6,
  pitch = 22,
  dot = 4.6,
  className,
  label,
}: {
  daily: { day: string; netProfit: number }[];
  rows?: number;
  pitch?: number;
  dot?: number;
  className?: string;
  label: string;
}) {
  const cols = ledColumns(daily);
  const max = Math.max(0, ...cols.map((c) => c.value));
  const W = cols.length * pitch;
  const H = (rows + 1) * pitch;
  const step = `${Math.round(700 / Math.max(1, cols.length))}ms`;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn("block h-auto w-full", className)}
      style={{ maxWidth: cols.length * 30, ["--step" as string]: step } as CSSProperties}
      role="img"
      aria-label={label}
    >
      {cols.map((c, i) => {
        const lit = ledLevel(c.value, max, rows);
        const loss = c.value < 0;
        const x = i * pitch + pitch / 2;
        return (
          <g key={c.from} className="meter-led-col" style={{ ["--i" as string]: i } as CSSProperties}>
            <title>{`${c.from === c.to ? c.from : `${c.from} – ${c.to}`}: ${Math.round(c.value).toLocaleString("en-US")}`}</title>
            {Array.from({ length: rows }, (_, k) => {
              const on = k < lit;
              const y = rows * pitch - k * pitch - pitch / 2;
              return <circle key={k} cx={x} cy={y} r={dot} fill={on ? "var(--led)" : "var(--led-off)"} opacity={on ? 0.5 + (0.5 * (k + 1)) / lit : 1} />;
            })}
            {/* the row under the baseline lights only on a loss day */}
            <circle cx={x} cy={rows * pitch + pitch / 2} r={dot} fill={loss ? "var(--signal)" : "var(--led-off)"} opacity={loss ? 1 : 0.6} />
          </g>
        );
      })}
    </svg>
  );
}

const A0 = -125;
const A1 = 125;

/** Scale top for the dial: a round number above both MER and break-even. */
export function dialMax(value: number | null, breakEven: number | null) {
  const top = Math.max(value ?? 0, (breakEven ?? 0) * 1.5, 4);
  return top <= 6 ? 6 : top <= 10 ? 10 : Math.ceil(top / 5) * 5;
}

/** Needle dial for MER: the stretch below break-even is the signal-orange danger zone. */
export function NeedleDial({ value, breakEven, size = 220, className }: { value: number | null; breakEven: number | null; size?: number; className?: string }) {
  const max = dialMax(value, breakEven);
  const ang = (v: number) => A0 + (Math.min(max, Math.max(0, v)) / max) * (A1 - A0);
  const cx = size / 2;
  const cy = size * 0.54;
  const R = size * 0.42;
  const pt = (r: number, a: number): [number, number] => [cx + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)];
  const arc = (r: number, a0: number, a1: number) => {
    const [x0, y0] = pt(r, a0);
    const [x1, y1] = pt(r, a1);
    return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
  };
  const minor = max <= 6 ? 0.1 : max <= 10 ? 0.25 : 0.5;
  const ticks: { v: number; major: boolean; half: boolean }[] = [];
  for (let i = 0; i <= Math.round(max / minor); i++) {
    const v = i * minor;
    const major = Math.abs(v - Math.round(v)) < 1e-6 && (max <= 10 || Math.round(v) % 5 === 0);
    ticks.push({ v, major, half: !major && Math.abs(v * 2 - Math.round(v * 2)) < 1e-6 });
  }
  const needle = value === null ? A0 : ang(value);
  return (
    <svg viewBox={`0 0 ${size} ${size * 0.84}`} className={cn("block h-auto w-full", className)} aria-hidden overflow="visible">
      {breakEven ? <path d={arc(R - 7, A0, ang(breakEven))} stroke="var(--signal)" strokeWidth={10} fill="none" opacity={0.92} /> : null}
      {ticks.map((t) => {
        const [x0, y0] = pt(R, ang(t.v));
        const [x1, y1] = pt(R - (t.major ? 16 : t.half ? 11 : 6), ang(t.v));
        return <line key={t.v} x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--fg)" strokeWidth={t.major ? 2 : 1} opacity={t.major ? 1 : 0.5} />;
      })}
      {ticks
        .filter((t) => t.major)
        .map((t) => {
          const [tx, ty] = pt(R - 31, ang(t.v));
          return (
            <text key={t.v} x={tx} y={ty + 4} textAnchor="middle" fontFamily="var(--font-num)" fontSize={size * 0.05} fill="var(--fg)">
              {Math.round(t.v)}
            </text>
          );
        })}
      <g
        className="meter-needle"
        style={{ transformOrigin: `${cx}px ${cy}px`, transform: `rotate(${needle}deg)`, ["--from" as string]: `${A0}deg` } as CSSProperties}
      >
        <line x1={cx} y1={cy + R * 0.16} x2={cx} y2={cy - R + 4} stroke="var(--fg)" strokeWidth={3} strokeLinecap="round" />
      </g>
      <circle cx={cx} cy={cy} r={size * 0.04} fill="var(--fg)" />
      <circle cx={cx} cy={cy} r={size * 0.014} fill="var(--surface)" />
    </svg>
  );
}
