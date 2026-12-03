"use client";

import { useEffect, useRef } from "react";
import { money } from "@/lib/format";

/**
 * Renders the final figure (server and first client render agree), then, only while
 * the receipt is printing, counts up to it. Reduced motion: no count.
 */
export function CountUp({ value, currency, className }: { value: number; currency: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const final = money(value, currency, { cents: false });
  useEffect(() => {
    const el = ref.current;
    if (!el || document.documentElement.hasAttribute("data-printed")) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const delay = 450;
    const dur = 650;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start - delay) / dur));
      const eased = 1 - Math.pow(1 - p, 3);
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
      <span ref={ref} className={className} aria-hidden="true" data-final={final}>
        {final}
      </span>
      <span className="sr-only">{final}</span>
    </>
  );
}
