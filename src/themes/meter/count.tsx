"use client";

import { useEffect, useRef } from "react";
import { money } from "@/lib/format";

/**
 * The screen's figure. Renders the final value; on the first Overview load of a
 * session it counts up from zero while the LEDs power on (900 ms). Reduced motion: no count.
 */
export function MeterCount({ value, currency, className }: { value: number; currency: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const final = money(value, currency, { cents: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.documentElement.hasAttribute("data-printed") || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.dataset.run = "done";
      return;
    }
    el.dataset.run = "1";
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start - 150) / 900));
      const eased = 1 - Math.pow(1 - p, 4);
      el.textContent = money(Math.round(value * eased), currency, { cents: false });
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = final;
    };
  }, [value, currency, final]);
  return (
    <>
      {/* The count is decoration: assistive tech and text readers get the final figure only. */}
      <span ref={ref} className={`meter-count ${className ?? ""}`} aria-hidden="true" data-final={final}>
        {final}
      </span>
      <span className="sr-only">{final}</span>
    </>
  );
}
