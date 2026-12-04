"use client";

import { useMemo, useState } from "react";
import { checkImportAction, commitImportAction, undoImportAction, type ImportPayload, type ImportState } from "@/app/switch-actions";
import { FormMessage } from "@/components/connect-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import type { ActionState } from "@/app/actions";
import { applyMapping, missingFields, readFile, suggest, type Mapping, type MapOptions } from "@/lib/switch/mapping";
import { PRESETS, TARGETS, presetById, type TargetId } from "@/lib/switch/presets";

const MAX_BYTES = 2_000_000;
const CHANNELS = [
  { value: "google", label: "Google Ads" },
  { value: "tiktok", label: "TikTok Ads" },
  { value: "bing", label: "Microsoft (Bing) Ads" },
  { value: "pinterest", label: "Pinterest Ads" },
  { value: "other", label: "Other" },
] as const;

type Step = "file" | "map" | "checked" | "done";

/**
 * Upload → detect → map → preview → check → import → undo. The file is read and mapped in the
 * browser for the preview; the server reads it again with the same code before anything is written.
 */
export function ImportWizard({ currency, defaultTarget, disabled }: { currency: string; defaultTarget: TargetId | null; disabled?: boolean }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [text, setText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<TargetId | null>(defaultTarget);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [options, setOptions] = useState<MapOptions>({ currency, dateOrder: "auto", channel: null, effectiveFrom: null });
  const [step, setStep] = useState<Step>("file");
  const [server, setServer] = useState<ImportState | null>(null);
  const [undo, setUndo] = useState<ActionState>({});
  const [pending, setPending] = useState(false);

  const table = useMemo(() => (text ? readFile(text) : null), [text]);
  const preview = useMemo(
    () => (table && target ? applyMapping(table, target, mapping, { ...options, currency: options.currency || currency }) : null),
    [table, target, mapping, options, currency],
  );
  const missing = target ? missingFields(target, mapping, options) : [];
  const preset = presetById(presetId);

  async function onFile(file: File | undefined) {
    setError(null);
    setServer(null);
    setUndo({});
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("The file is larger than 2 MB. Split it and import the parts.");
    if (/\.xlsx?$/i.test(file.name)) return setError("This is an Excel file. Save or export it as CSV first (File › Save as › CSV).");
    const content = await file.text();
    const t = readFile(content);
    if (!t.headers.length || !t.rows.length) return setError("No rows found. Is this a CSV file with a header row?");
    const s = suggest(t, defaultTarget);
    setFileName(file.name);
    setText(content);
    setTarget(s.target);
    setPresetId(s.preset?.id ?? null);
    setMapping(s.mapping);
    setOptions((o) => ({ ...o, channel: s.preset?.channel ?? o.channel ?? null }));
    setStep("map");
  }

  function choose(nextTarget: TargetId | null, nextPreset: string | null) {
    if (!table) return;
    const s = suggest(table, nextTarget, nextPreset);
    setTarget(s.target);
    setPresetId(s.preset?.id ?? null);
    setMapping(s.mapping);
    setOptions((o) => ({ ...o, channel: s.preset?.channel ?? o.channel ?? null }));
    setServer(null);
    setStep("map");
  }

  const payload = (): ImportPayload => ({
    text,
    target: target!,
    presetId,
    mapping,
    options: {
      channel: options.channel ?? null,
      currency: options.currency || null,
      dateOrder: options.dateOrder ?? "auto",
      effectiveFrom: options.effectiveFrom || null,
    },
    fileName,
  });

  async function run(commit: boolean) {
    setPending(true);
    setUndo({});
    const res = commit ? await commitImportAction(payload()) : await checkImportAction(payload());
    setServer(res);
    if (res.ok) setStep(commit ? "done" : "checked");
    setPending(false);
  }

  const headerOptions =
    table?.headers.map((h, i) => ({ i, label: h || `Column ${i + 1}`, sample: table.rows.find((r) => (r.cells[i] ?? "").trim())?.cells[i]?.trim() ?? "" })) ??
    [];
  const r = server?.result;

  return (
    <div className="grid gap-5 px-5 pb-5" data-testid="import-wizard">
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted" aria-label="Import steps">
        {(["Choose a file", "Map columns", "Check", "Import"] as const).map((label, i) => {
          const active = ["file", "map", "checked", "done"].indexOf(step) >= i;
          return (
            <li key={label} className={active ? "font-semibold text-fg" : undefined}>
              {i + 1}. {label}
            </li>
          );
        })}
      </ol>

      <Field
        label="CSV file"
        htmlFor="import-file"
        hint="Exports from Shopify, Triple Whale, Lifetimely, BeProfit, TrueProfit, Google Ads, TikTok Ads, Microsoft Ads or Pinterest, or any CSV. Up to 2 MB."
      >
        <Input
          id="import-file"
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="pt-1.5"
          onChange={(e) => void onFile(e.currentTarget.files?.[0])}
        />
      </Field>
      {error ? (
        <p role="alert" className="text-[13px] text-loss">
          {error}
        </p>
      ) : null}

      {table ? (
        <section aria-label="What the file holds" className="grid gap-4 rounded-lg border border-border p-4">
          <p className="text-[13px] text-fg-2" data-testid="import-detected">
            {fileName}: {table.rows.length.toLocaleString("en-US")} rows, {table.headers.length} columns
            {table.delimiter !== "," ? ` (separated by ${table.delimiter === ";" ? "semicolons" : "tabs"})` : ""}
            {table.headerRow > 0 ? `, header on line ${table.headerRow + 1}` : ""}.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Import into" htmlFor="import-target">
              <Select id="import-target" value={target ?? ""} onChange={(e) => choose((e.target.value || null) as TargetId | null, null)}>
                <option value="">Pick one</option>
                {Object.values(TARGETS).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Format" htmlFor="import-preset">
              <Select id="import-preset" value={presetId ?? ""} onChange={(e) => choose(target, e.target.value || null)} disabled={!target}>
                <option value="">My own columns (map below)</option>
                {PRESETS.filter((p) => !target || p.target === target).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.beta ? " (beta)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {preset ? (
            <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-fg-2" data-testid="import-preset">
              Recognised: <strong className="font-semibold text-fg">{preset.label}</strong>
              {preset.beta ? (
                <Badge tone="warning">Beta: built from the documented columns, check the preview</Badge>
              ) : (
                <Badge tone="success">Tested format</Badge>
              )}
              {preset.note ? <span className="basis-full text-muted">{preset.note}</span> : null}
            </p>
          ) : null}

          {target ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2" aria-label="Column mapping">
                {TARGETS[target].fields.map((f) => (
                  <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} htmlFor={`map-${f.key}`} hint={f.hint}>
                    <Select
                      id={`map-${f.key}`}
                      value={mapping[f.key] ?? ""}
                      onChange={(e) => {
                        setMapping((m) => ({ ...m, [f.key]: e.target.value === "" ? null : Number(e.target.value) }));
                        setServer(null);
                        setStep("map");
                      }}
                    >
                      <option value="">Not in this file</option>
                      {headerOptions.map((h) => (
                        <option key={h.i} value={h.i}>
                          {h.label}
                          {h.sample ? ` (e.g. ${h.sample.slice(0, 24)})` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {target === "ad_spend" ? (
                  <Field label="Channel for rows without one" htmlFor="import-channel">
                    <Select
                      id="import-channel"
                      value={options.channel ?? ""}
                      onChange={(e) => setOptions((o) => ({ ...o, channel: (e.target.value || null) as MapOptions["channel"] }))}
                    >
                      <option value="">None</option>
                      {CHANNELS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                {target !== "cogs" ? (
                  <Field label="Currency of the amounts" htmlFor="import-currency" hint={`Other than ${currency}: converted at each day's ECB rate.`}>
                    <Input
                      id="import-currency"
                      value={options.currency ?? ""}
                      maxLength={3}
                      onChange={(e) => setOptions((o) => ({ ...o, currency: e.target.value.toUpperCase() || null }))}
                    />
                  </Field>
                ) : (
                  <Field label="Costs without a date apply from" htmlFor="import-from" hint="Empty: every past order uses them.">
                    <Input
                      id="import-from"
                      type="date"
                      value={options.effectiveFrom ?? ""}
                      onChange={(e) => setOptions((o) => ({ ...o, effectiveFrom: e.target.value || null }))}
                    />
                  </Field>
                )}
                <Field label="Dates like 03/04/2026" htmlFor="import-dates">
                  <Select
                    id="import-dates"
                    value={options.dateOrder ?? "auto"}
                    onChange={(e) => setOptions((o) => ({ ...o, dateOrder: e.target.value as MapOptions["dateOrder"] }))}
                  >
                    <option value="auto">Work it out</option>
                    <option value="dmy">Day first (3 April)</option>
                    <option value="mdy">Month first (4 March)</option>
                  </Select>
                </Field>
              </div>
            </>
          ) : (
            <p className="text-[13px] text-muted">Pick what this file holds.</p>
          )}
        </section>
      ) : null}

      {preview && target ? (
        <section aria-label="Preview" className="grid gap-3" data-testid="import-preview">
          <p className="text-[13px] text-fg-2">
            Preview: {preview.records.length.toLocaleString("en-US")} {preview.records.length === 1 ? "row" : "rows"} to import
            {preview.rejected.length ? `, ${preview.rejected.length} rejected` : ""}
            {preview.duplicates ? `, ${preview.duplicates} exact duplicate${preview.duplicates === 1 ? "" : "s"} dropped` : ""}
            {preview.merged ? `, ${preview.merged} merged into another row` : ""}.
          </p>
          {missing.length ? (
            <p role="alert" className="text-[13px] text-loss" data-testid="import-missing">
              Still needed: {missing.join(", ")}.
            </p>
          ) : null}
          {preview.warnings.map((w) => (
            <p key={w} className="text-[12.5px] text-warn">
              {w}
            </p>
          ))}
          {preview.records.length ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[520px] text-[12.5px]">
                <caption className="sr-only">First rows as they will be imported</caption>
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    {Object.keys(preview.records[0]!)
                      .filter((k) => k !== "line")
                      .map((k) => (
                        <th key={k} scope="col" className="px-3 py-1.5 text-left font-medium">
                          {k}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.records.slice(0, 10).map((rec, i) => (
                    <tr key={i} className="rule-t">
                      {Object.entries(rec)
                        .filter(([k]) => k !== "line")
                        .map(([k, v]) => (
                          <td key={k} className="px-3 py-1.5 whitespace-nowrap num">
                            {v === null ? "—" : String(v)}
                          </td>
                        ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {preview.rejected.length ? <Rejections items={preview.rejected} /> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || pending || missing.length > 0 || !preview.records.length}
              onClick={() => void run(false)}
              data-testid="import-check"
            >
              {pending && step !== "checked" ? "Checking…" : "Check against the store"}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={disabled || pending || step !== "checked" || !server?.ok}
              onClick={() => void run(true)}
              data-testid="import-commit"
            >
              {pending && step === "checked" ? "Importing…" : "Import"}
            </Button>
          </div>
        </section>
      ) : null}

      {server?.error ? (
        <p role="alert" className="text-[13px] text-loss" data-testid="import-error">
          {server.error}
        </p>
      ) : null}
      {r ? (
        <section
          aria-label={server?.committed ? "Import result" : "Check result"}
          className="grid gap-2 rounded-lg bg-surface-2 p-4 text-[13px]"
          data-testid={server?.committed ? "import-result" : "import-check-result"}
        >
          <p className="font-semibold text-fg">
            {server?.committed ? "Imported" : "If you import"}: {r.added} new, {r.changed} changed, {r.unchanged} unchanged
            {r.skipped.length ? `, ${r.skipped.length} skipped` : ""}.
          </p>
          {r.importedBefore ? (
            <p className="text-fg-2">This file was imported the same way on {r.importedBefore.slice(0, 10)}; anything unchanged is left as it is.</p>
          ) : null}
          {r.warnings.map((w) => (
            <p key={w} className="text-warn">
              {w}
            </p>
          ))}
          {r.skipped.length ? <Rejections items={r.skipped} /> : null}
          {server?.committed ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={disabled || pending}
                data-testid="import-undo"
                onClick={async () => {
                  setPending(true);
                  setUndo(await undoImportAction());
                  setPending(false);
                }}
              >
                Undo this import
              </Button>
              <FormMessage state={undo} />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Rejections({ items }: { items: { line: number; reason: string }[] }) {
  return (
    <details className="text-[12.5px] text-fg-2" data-testid="import-rejected">
      <summary className="cursor-pointer font-medium text-fg">
        {items.length} row{items.length === 1 ? "" : "s"} not imported, with the reason
      </summary>
      <ul className="mt-1.5 grid max-h-56 gap-0.5 overflow-auto">
        {items.slice(0, 200).map((x, i) => (
          <li key={i}>
            Line {x.line}: {x.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}
