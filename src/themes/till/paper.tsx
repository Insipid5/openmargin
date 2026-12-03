import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A strip of thermal paper with torn edges. `print` makes it print in on the first Overview load. */
export function Paper({ className, children, print, edge, ...props }: ComponentProps<"div"> & { print?: boolean; edge?: "both" | "bottom" }) {
  return (
    <div className={cn("paper", className)} data-print={print ? "" : undefined} data-edge={edge} {...props}>
      <div aria-hidden className="paper-grain" />
      <div className="relative">{children}</div>
    </div>
  );
}

export function Rule() {
  return <hr className="rc-rule" />;
}

/** One receipt line: label left, figure right. */
export function Line({
  label,
  value,
  sub,
  total,
  tone,
  className,
}: {
  label: ReactNode;
  value?: ReactNode;
  sub?: ReactNode;
  total?: boolean;
  tone?: "loss" | "profit" | "muted";
  className?: string;
}) {
  return (
    <div className={cn("rc-line", total && "rc-total", tone && `rc-${tone}`, className)}>
      <span>
        {label}
        {sub ? <span className="block text-[11px] leading-snug normal-case rc-muted">{sub}</span> : null}
      </span>
      {value !== undefined ? <span>{value}</span> : null}
    </div>
  );
}

/** Decorative barcode, deterministic for a given seed. */
export function Barcode({ seed, bars = 46, className }: { seed: string; bars?: number; className?: string }) {
  let s = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 233280, 7);
  const out: { w: number; gap: number }[] = [];
  for (let i = 0; i < bars; i++) {
    s = (s * 9301 + 49297) % 233280;
    out.push({ w: 1 + Math.floor((s / 233280) * 3.2), gap: 1 + ((s >> 3) % 3) });
  }
  return (
    <div aria-hidden className={cn("rc-barcode", className)}>
      {out.map((b, i) => (
        <i key={i} style={{ width: b.w, marginRight: b.gap }} />
      ))}
    </div>
  );
}

/** The red rubber stamp. Only for real losses: callers decide, LossStamp enforces it. */
export function Stamp({ children, rotate = -7, className }: { children: ReactNode; rotate?: number; className?: string }) {
  return (
    <span className={cn("stamp", className)} style={{ ["--rot" as string]: `${rotate}deg` }}>
      {children}
    </span>
  );
}
