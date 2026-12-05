"use client";

import { useState } from "react";
import { compareSideBySideAction, sampleSideBySideAction } from "@/app/side-by-side-actions";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { money } from "@/lib/format";
import { METRICS, type ColumnMap, type MetricId } from "@/lib/side-by-side/compare";
import type { SideBySideResult } from "@/lib/side-by-side/data";

const MAX_BYTES = 2_000_000;
const TOLERANCES = [
  { value: "0.005", label: "0.5%" },
  { value: "0.01", label: "1%" },
  { value: "0.02", label: "2%" },
  { value: "0.05", label: "5%" },
];

/** Upload a daily export from another tool and see it next to OpenMargin's numbers, day by day. */
export function SideBySide({ demo }: { demo: boolean }) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [map, setMap] = useState<ColumnMap | undefined>(undefined);
  const [tolerance, setTolerance] = useState("0.01");
  const [result, setResult] = useState<SideBySideResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showDays, setShowDays] = useState(false);

  async function run(content: string, nextMap: ColumnMap | undefined, tol: string) {
    setPending(true);
    setError(null);
    const res = await compareSideBySideAction({ text: content, map: nextMap, tolerancePct: Number(tol) });
    setPending(false);
    if (res.error) return setError(res.error);
    setResult(res.result ?? null);
    if (res.result) setMap(res.result.map);
  }

  async function onFile(file: File | undefined) {
    setError(null);
    setResult(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("The file is larger than 2 MB. Export fewer days.");
    if (/\.xlsx?$/i.test(file.name)) return setError("This is an Excel file. Save or export it as CSV first.");
    const content = await file.text();
    setText(content);
    setFileName(file.name);
    setMap(undefined);
    await run(content, undefined, tolerance);
  }

  async function onSample() {
    const res = await sampleSideBySideAction();
    if (res.error || !res.text) return setError(res.error ?? "No sample.");
    setText(res.text);
    setFileName("shopify-total-sales-over-time.csv (sample)");
    setMap(undefined);
    await run(res.text, undefined, tolerance);
  }

  const c = result?.comparison;
  const currency = result?.currency || "USD";
  const fmt = (id: MetricId, n: number) => (id === "orders" ? String(Math.round(n)) : money(n, currency, { cents: true }));
  const shown = c ? METRICS.filter((m) => c.metrics.some((s) => s.id === m.id)) : [];

  return (
    <div className="grid min-w-0 gap-4 border-t border-border px-5 py-4 [&>*]:min-w-0" data-testid="side-by-side">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1.5 text-[13px] font-medium">
          Daily export (CSV)
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={(e) => onFile(e.target.files?.[0])}
            className="text-[13px] file:mr-3 file:h-8 file:rounded-lg file:border-[1.5px] file:border-fg/80 file:bg-transparent file:px-3 file:text-fg"
            data-testid="sbs-file"
          />
        </label>
        {demo ? (
          <Button type="button" size="sm" variant="primary" onClick={onSample} disabled={pending} data-testid="sbs-sample">
            Try a sample Shopify report
          </Button>
        ) : null}
        <label className="grid gap-1.5 text-[13px] font-medium">
          Counts as a match within
          <Select
            value={tolerance}
            onChange={(e) => {
              setTolerance(e.target.value);
              if (text) void run(text, map, e.target.value);
            }}
            className="w-28"
          >
            {TOLERANCES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </label>
        {pending ? <span className="text-[13px] text-muted">Comparing…</span> : null}
      </div>

      {error ? (
        <p role="alert" className="text-[13px] text-loss">
          {error}
        </p>
      ) : null}
      {result?.message ? <p className="text-[13px] text-warn">{result.message}</p> : null}

      {result && result.headers.length ? (
        <details className="text-[13px]" open={!c || !c.metrics.length}>
          <summary className="cursor-pointer font-medium">
            Columns in {fileName ?? "the file"}: {Object.keys(result.map).length} matched
          </summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {(["date", ...METRICS.map((m) => m.id)] as (MetricId | "date")[]).map((key) => (
              <label key={key} className="grid gap-1 text-xs text-muted">
                {key === "date" ? "Day" : METRICS.find((m) => m.id === key)!.label}
                <Select
                  value={map?.[key] ?? ""}
                  onChange={(e) => {
                    const next = { ...(map ?? {}), [key]: e.target.value };
                    setMap(next);
                    void run(text, next, tolerance);
                  }}
                >
                  <option value="">Not in the file</option>
                  {result.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>
        </details>
      ) : null}

      {c && c.metrics.length ? (
        <div className="grid min-w-0 gap-3 [&>*]:min-w-0" data-testid="sbs-result">
          <p className="text-[15px] font-semibold">
            {Math.round(c.score * 100)}% of day-lines match
            <span className="ml-2 text-[13px] font-normal text-muted">
              {c.from} to {c.to}, {c.rows.length} days
              {c.daysOutside ? `, ${c.daysOutside} day${c.daysOutside === 1 ? "" : "s"} in the file before or after OpenMargin's data` : ""}
            </span>
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <caption className="sr-only">Totals per line</caption>
              <thead className="label text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 text-left font-medium">
                    Line
                  </th>
                  <th scope="col" className="py-2 pr-4 text-left font-medium">
                    Days matching
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    OpenMargin
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Their file
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Difference
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.metrics.map((m) => {
                  const tone = m.matched === m.days ? "success" : m.totalOk ? "warning" : "danger";
                  return (
                    <tr key={m.id} className="rule-t align-top" data-metric={m.id} data-tone={tone}>
                      <th scope="row" className="py-2 pr-4 text-left font-medium">
                        <span className="flex items-center gap-2">
                          <StatusDot tone={tone} />
                          {m.label}
                        </span>
                        {m.hints.length ? (
                          <ul className="mt-1 grid max-w-[62ch] gap-1 text-xs font-normal text-fg-2">
                            {m.hints.map((h) => (
                              <li key={h}>{h}</li>
                            ))}
                          </ul>
                        ) : null}
                      </th>
                      <td className="py-2 pr-4">
                        {m.matched} of {m.days}
                        {tone === "warning" ? (
                          <Badge tone="warning" className="ml-2">
                            Total agrees
                          </Badge>
                        ) : null}
                      </td>
                      <td className="tnum py-2 pr-4 text-right">{fmt(m.id, m.ours)}</td>
                      <td className="tnum py-2 pr-4 text-right">{fmt(m.id, m.theirs)}</td>
                      <td className="tnum py-2 text-right">{fmt(m.id, m.diff)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowDays((v) => !v)} aria-expanded={showDays}>
              {showDays ? "Hide" : "Show"} every day
            </Button>
            {showDays ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-[12px]">
                  <caption className="sr-only">Day by day: OpenMargin / their file</caption>
                  <thead className="label text-muted">
                    <tr>
                      <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                        Day
                      </th>
                      {shown.map((m) => (
                        <th key={m.id} scope="col" className="py-1.5 pr-3 text-right font-medium">
                          {m.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {c.rows.map((r) => (
                      <tr key={r.date} className="rule-t">
                        <th scope="row" className="py-1.5 pr-3 text-left font-mono font-normal">
                          {r.date}
                        </th>
                        {shown.map((m) => {
                          const cell = r.cells[m.id];
                          return (
                            <td key={m.id} className={`tnum py-1.5 pr-3 text-right ${cell && !cell.ok ? "text-loss" : ""}`}>
                              {cell ? (
                                <>
                                  {fmt(m.id, cell.ours)}
                                  <span className="block text-muted">{fmt(m.id, cell.theirs)}</span>
                                </>
                              ) : (
                                "–"
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-xs text-muted">Each cell: OpenMargin above, their file below. Red: outside the tolerance.</p>
              </div>
            ) : null}
          </div>
          {result.skipped.length ? (
            <p className="text-xs text-muted">
              {result.skipped.length} row{result.skipped.length === 1 ? "" : "s"} skipped: {result.skipped.slice(0, 3).map((s) => `line ${s.line}, ${s.reason}`).join("; ")}
              {result.skipped.length > 3 ? "…" : ""}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
