"use client";

import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { integer, money, multiple, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

export type CellFormat = "text" | "money" | "moneyCents" | "int" | "decimal" | "percent" | "multiple";

export interface Column {
  key: string;
  label: string;
  format?: CellFormat;
  /** Colour the value green/red by sign (profit columns). */
  signed?: boolean;
  /** Draw a value as text-loss when it is below this number (e.g. ROAS under break-even). */
  warnBelow?: number;
  hint?: string;
  className?: string;
}

export interface Row {
  id: string;
  href?: string;
  sub?: string | null;
  children?: Row[];
  [key: string]: unknown;
}

function formatCell(value: unknown, format: CellFormat, currency: string): string {
  if (format === "text") return value === null || value === undefined ? "—" : String(value);
  const n = value as number | null;
  switch (format) {
    case "money":
      return money(n, currency, { cents: false });
    case "moneyCents":
      return money(n, currency, { cents: true });
    case "int":
      return integer(n);
    case "decimal":
      return n === null || n === undefined ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 1, maximumFractionDigits: 1 });
    case "percent":
      return percent(n);
    case "multiple":
      return multiple(n);
  }
}

export function DataTable({
  columns,
  rows,
  currency,
  initialSort,
  empty,
  caption,
}: {
  columns: Column[];
  rows: Row[];
  currency: string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  empty?: ReactNode;
  caption: string;
}) {
  const [sort, setSort] = useState(initialSort ?? { key: columns[1]?.key ?? columns[0]!.key, dir: "desc" as const });
  const [open, setOpen] = useState<Set<string>>(new Set());

  const sorted = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    const val = (r: Row) => r[sort.key];
    return [...rows].sort((a, b) => {
      const x = val(a),
        y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [rows, sort]);

  if (rows.length === 0) return <div className="px-5 py-12 text-center text-[13px] text-muted">{empty ?? "Nothing to show for this range."}</div>;

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const anyExpandable = rows.some((r) => r.children?.length);

  const renderRow = (r: Row, depth: number) => {
    const expandable = Boolean(r.children?.length);
    const isOpen = open.has(r.id);
    return (
      <Fragment key={r.id}>
        <tr className={cn("group rule-t transition-colors hover:bg-surface-2", depth > 0 && "bg-surface-2/50")}>
          {columns.map((c, i) => {
            const raw = r[c.key];
            const text = formatCell(raw, c.format ?? "text", currency);
            const num = typeof raw === "number" ? raw : null;
            const tone =
              num === null
                ? ""
                : c.signed
                  ? num < 0
                    ? "text-loss"
                    : "text-fg"
                  : c.warnBelow !== undefined && num < c.warnBelow
                    ? "text-loss"
                    : "";
            if (i === 0) {
              return (
                <th key={c.key} scope="row" className="max-w-[340px] py-2.5 pr-4 pl-5 text-left text-[13.5px] font-normal">
                  <div className="flex items-center gap-1.5" style={{ paddingLeft: depth * 22 }}>
                    {expandable ? (
                      <button
                        type="button"
                        onClick={() => toggle(r.id)}
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} variants of ${text}`}
                        className="-ml-1 inline-flex size-5 items-center justify-center rounded text-muted hover:bg-surface-2 hover:text-fg"
                      >
                        <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} aria-hidden />
                      </button>
                    ) : anyExpandable && depth === 0 ? (
                      <span aria-hidden className="-ml-1 inline-block w-5 shrink-0" />
                    ) : null}
                    <div className="min-w-0">
                      {r.href ? (
                        <Link href={r.href} className="block truncate font-medium text-fg underline decoration-border-strong decoration-1 underline-offset-[3px] hover:text-profit hover:decoration-current">
                          {text}
                        </Link>
                      ) : (
                        <span className={cn("block truncate text-fg", depth === 0 && "font-medium")}>{text}</span>
                      )}
                      {r.sub ? <span className="block truncate text-xs text-muted">{r.sub}</span> : null}
                    </div>
                  </div>
                </th>
              );
            }
            return (
              <td key={c.key} className={cn("px-4 py-2.5 text-right text-[12.5px] whitespace-nowrap text-fg num", tone, c.className)}>
                {text}
              </td>
            );
          })}
        </tr>
        {expandable && isOpen ? r.children!.map((ch) => renderRow(ch, depth + 1)) : null}
      </Fragment>
    );
  };

  return (
    <div className="overflow-x-auto">
      {/* Below 760 px the table scrolls inside its box: say so, because a phone shows no scrollbar. */}
      <p className="sticky left-0 px-5 pb-2 text-[12px] text-muted min-[760px]:hidden" data-scroll-hint>
        Swipe sideways for every column →
      </p>
      <table className="w-full min-w-[760px] border-collapse text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c, i) => {
              const active = sort.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  className={cn("pt-1 pb-2 whitespace-nowrap text-muted label", i === 0 ? "pr-4 pl-5 text-left" : "px-4 text-right")}
                >
                  <button
                    type="button"
                    title={c.hint}
                    onClick={() => setSort({ key: c.key, dir: active && sort.dir === "desc" ? "asc" : "desc" })}
                    className={cn("inline-flex items-center gap-1 rounded [text-transform:inherit] hover:text-fg", active && "text-fg")}
                  >
                    {c.label}
                    {active ? sort.dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden /> : null}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{sorted.map((r) => renderRow(r, 0))}</tbody>
      </table>
    </div>
  );
}
