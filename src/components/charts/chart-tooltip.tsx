import type { ReactNode } from "react";

export function TooltipCard({ title, rows }: { title: ReactNode; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-48 rounded-[var(--radius-control)] bg-surface px-3 py-2.5 text-xs shadow-[var(--shadow-pop)]">
      <p className="mb-1.5 text-muted label">{title}</p>
      <dl className="grid gap-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-1.5 text-fg-2">
              {r.color ? <span aria-hidden className="size-2" style={{ background: r.color }} /> : null}
              {r.label}
            </dt>
            <dd className="font-medium text-fg num">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function LegendItem({ color, label, shape = "square" }: { color: string; label: string; shape?: "square" | "line" }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-2">
      {shape === "line" ? (
        <svg aria-hidden width="16" height="4" className="overflow-visible">
          <line x1="1" x2="15" y1="2" y2="2" stroke={color} strokeWidth="2" strokeLinecap="round" style={{ strokeDasharray: "var(--chart-spend-dash)" }} />
        </svg>
      ) : (
        <span aria-hidden className="size-2.5" style={{ background: color }} />
      )}
      {label}
    </span>
  );
}
