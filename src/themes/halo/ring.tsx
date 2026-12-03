"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { money } from "@/lib/format";
import { ringArcs, ringValue } from "./geometry";

export const COST_COLORS = ["var(--halo-c1)", "var(--halo-c2)", "var(--halo-c3)", "var(--halo-c4)", "var(--halo-c5)"];

/** Played once per browser session (shared with Till's print-in, see PrintOnce). */
const played = () => document.documentElement.hasAttribute("data-printed");

/**
 * The Halo profit ring. Server and first client render show the final state. When
 * `intro` is set and the intro has not played this session (and motion is allowed),
 * the ring starts as a full revenue circle and each cost carves its slice away while
 * the centre figure counts down from revenue to profit, in 1.1 s.
 */
export function HaloRing({
  size,
  width,
  revenue,
  costs,
  currency,
  label,
  sub,
  intro = false,
  centerClass = "text-[40px]",
  ariaLabel,
  value,
}: {
  size: number;
  width: number;
  revenue: number;
  costs: number[];
  currency: string;
  label: ReactNode;
  sub?: ReactNode;
  intro?: boolean;
  centerClass?: string;
  ariaLabel: string;
  /**
   * The figure in the centre, from the metrics engine (net profit). Without it the centre is revenue
   * minus the drawn costs, which differs when a line is a credit (a negative cost is not drawn).
   */
  value?: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const root = useRef<HTMLDivElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  const drawnProfit = revenue - costs.reduce((a, b) => a + Math.max(0, b), 0);
  const profitValue = value ?? drawnProfit;
  const final = money(profitValue, currency, { cents: false });

  const cx = size / 2;
  const r = (size - width) / 2 - width * 0.35;
  const C = 2 * Math.PI * r;
  const segGap = Math.max(2, width * 0.16);
  const rimR = r - width * 0.26;
  const lossR = r - width * 1.05;

  /** Writes arc geometry straight to the SVG nodes (no React render per frame). */
  function paint(host: HTMLElement, arcs: ReturnType<typeof ringArcs>) {
    const q = (k: string) => host.querySelectorAll<SVGElement>(`[data-arc="${k}"]`);
    const profitLen = Math.max(0, arcs.profit * C - width);
    for (const node of q("profit")) {
      node.setAttribute("stroke-dasharray", `${profitLen} ${C * 2}`);
      node.setAttribute("visibility", profitLen > 0.5 ? "visible" : "hidden");
    }
    const rimC = 2 * Math.PI * rimR;
    for (const node of q("rim")) {
      const len = Math.max(0, arcs.profit * rimC - width * 1.2);
      node.setAttribute("stroke-dasharray", `${len} ${rimC * 2}`);
      node.setAttribute("visibility", len > 2 ? "visible" : "hidden");
    }
    const end = arcs.profit * 2 * Math.PI - width / 2 / r;
    for (const node of q("cap")) {
      node.setAttribute("cx", String(cx + r * Math.sin(end)));
      node.setAttribute("cy", String(cx - r * Math.cos(end)));
      node.setAttribute("visibility", profitLen > 0.5 ? "visible" : "hidden");
    }
    arcs.segs.forEach((s, i) => {
      const node = host.querySelector<SVGElement>(`[data-arc="seg${i}"]`);
      if (!node) return;
      const len = Math.max(0, (s.end - s.start) * C - segGap);
      node.setAttribute("stroke-dasharray", `${len} ${C * 2}`);
      node.setAttribute("stroke-dashoffset", String(-(s.start * C + segGap / 2)));
      node.setAttribute("visibility", len > 0.3 ? "visible" : "hidden");
    });
    const lossC = 2 * Math.PI * lossR;
    for (const node of q("loss")) {
      const len = Math.max(0, arcs.loss * lossC - width * 0.5);
      node.setAttribute("stroke-dasharray", `${len} ${lossC * 2}`);
      node.setAttribute("visibility", len > 0.5 ? "visible" : "hidden");
    }
  }

  useEffect(() => {
    const el = root.current;
    const figure = num.current;
    if (!el || !intro) return;
    if (played() || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.dataset.run = "done";
      return;
    }
    el.dataset.run = "1";
    const dur = 1100;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      paint(el, ringArcs(revenue, costs, t));
      // Counts down from revenue and lands exactly on the engine's figure.
      if (figure) figure.textContent = money(Math.round(ringValue(revenue, costs, t) + (profitValue - drawnProfit) * t), currency, { cents: false });
      if (t < 1) raf = requestAnimationFrame(tick);
      else el.dataset.run = "done";
    };
    paint(el, ringArcs(revenue, costs, 0));
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      paint(el, ringArcs(revenue, costs, 1));
      if (figure) figure.textContent = final;
    };
    // costs is a fresh array each render; its contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intro, revenue, currency, final, profitValue, drawnProfit, costs.join(",")]);

  // Final geometry for the server render.
  const arcs = ringArcs(revenue, costs, 1);
  const profitLen = Math.max(0, arcs.profit * C - width);
  const rimC = 2 * Math.PI * rimR;
  const rimLen = Math.max(0, arcs.profit * rimC - width * 1.2);
  const end = arcs.profit * 2 * Math.PI - width / 2 / r;
  const lossC = 2 * Math.PI * lossR;
  const lossLen = Math.max(0, arcs.loss * lossC - width * 0.5);
  const rot = `rotate(-90 ${cx} ${cx})`;
  const loss = profitValue < 0;

  return (
    <div ref={root} className="halo-ring relative mx-auto shrink-0" style={{ width: size, height: size }} data-halo-intro={intro ? "" : undefined}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} overflow="visible" role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={`${uid}j`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--chart-profit-hi)" />
            <stop offset="1" stopColor="var(--chart-profit)" />
          </linearGradient>
          <filter id={`${uid}g`} filterUnits="userSpaceOnUse" x={-size * 0.25} y={-size * 0.25} width={size * 1.5} height={size * 1.5}>
            <feGaussianBlur stdDeviation={width * 0.6} />
          </filter>
          <radialGradient id={`${uid}face`} cx="0.5" cy="0.38" r="0.62">
            <stop offset="0" stopColor="var(--halo-face-hi)" />
            <stop offset="1" stopColor="var(--halo-face)" />
          </radialGradient>
        </defs>
        {/* porcelain dish behind the ring */}
        <circle cx={cx} cy={cx} r={size / 2 - 1} fill={`url(#${uid}face)`} className="halo-dish" />
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--halo-track)" strokeWidth={width} />
        <g transform={rot}>
          {arcs.segs.map((s, i) => {
            const len = Math.max(0, (s.end - s.start) * C - segGap);
            return (
              <circle
                key={i}
                data-arc={`seg${i}`}
                cx={cx}
                cy={cx}
                r={r}
                fill="none"
                stroke={COST_COLORS[i % COST_COLORS.length]}
                strokeWidth={width}
                strokeDasharray={`${len} ${C * 2}`}
                strokeDashoffset={-(s.start * C + segGap / 2)}
                visibility={len > 0.3 ? "visible" : "hidden"}
              />
            );
          })}
          <circle
            data-arc="profit"
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke="var(--chart-profit)"
            strokeWidth={width}
            strokeLinecap="round"
            strokeDasharray={`${profitLen} ${C * 2}`}
            strokeDashoffset={-width / 2}
            filter={`url(#${uid}g)`}
            className="halo-glow"
            visibility={profitLen > 0.5 ? "visible" : "hidden"}
          />
          <circle
            data-arc="profit"
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke={`url(#${uid}j)`}
            strokeWidth={width}
            strokeLinecap="round"
            strokeDasharray={`${profitLen} ${C * 2}`}
            strokeDashoffset={-width / 2}
            visibility={profitLen > 0.5 ? "visible" : "hidden"}
          />
          <circle
            data-arc="rim"
            cx={cx}
            cy={cx}
            r={rimR}
            fill="none"
            stroke="white"
            strokeOpacity={0.32}
            strokeWidth={Math.max(1, width * 0.06)}
            strokeLinecap="round"
            strokeDasharray={`${rimLen} ${rimC * 2}`}
            strokeDashoffset={-width * 0.6}
            visibility={rimLen > 2 ? "visible" : "hidden"}
          />
          <circle
            data-arc="loss"
            cx={cx}
            cy={cx}
            r={lossR}
            fill="none"
            stroke="var(--chart-loss)"
            strokeWidth={Math.max(3, width * 0.32)}
            strokeLinecap="round"
            strokeDasharray={`${lossLen} ${lossC * 2}`}
            strokeDashoffset={-width * 0.25}
            visibility={lossLen > 0.5 ? "visible" : "hidden"}
          />
        </g>
        {/* the glowing end cap of the profit arc */}
        <circle
          data-arc="cap"
          cx={cx + r * Math.sin(end)}
          cy={cx - r * Math.cos(end)}
          r={width * 0.62}
          fill="var(--chart-profit-hi)"
          filter={`url(#${uid}g)`}
          className="halo-cap"
          visibility={profitLen > 0.5 ? "visible" : "hidden"}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center px-[14%] text-center">
        <div className="text-[13px] leading-tight text-muted">{label}</div>
        <div className={`halo-figure mt-1 mb-1 leading-none ${loss ? "text-loss" : "text-fg"} ${centerClass}`}>
          {/* The count-down is decoration: assistive tech and text readers get the final figure only. */}
          <span ref={num} aria-hidden="true" data-final={final}>
            {final}
          </span>
          <span className="sr-only">{final}</span>
        </div>
        {sub ? <div className="text-[12.5px] leading-snug font-medium">{sub}</div> : null}
      </div>
    </div>
  );
}
