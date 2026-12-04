"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import type { ActionState } from "@/app/actions";
import { addShopifyPaymentsRuleAction, previewCostRuleAction, saveCostRuleAction, saveExpenseAction, type PreviewState } from "@/app/cost-actions";
import { FieldHelp, FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { money } from "@/lib/format";
import type { CostRule, Expense, RuleKind } from "@/lib/metrics/cost-rules";

const KINDS: { value: RuleKind; label: string; hint: string }[] = [
  { value: "shipping", label: "Shipping (carrier)", hint: "What the carrier charges per parcel: by country, weight band and carrier or shipping method." },
  { value: "packaging", label: "Packaging per order", hint: "Box, filler, label: a fixed amount on every order (optionally per item too)." },
  { value: "pick", label: "Pick fee per item", hint: "What your warehouse or 3PL charges per item picked." },
  { value: "gateway", label: "Payment fee", hint: "Percentage of the order total (incl. tax and shipping) plus a fixed fee, per payment gateway." },
  { value: "channel", label: "Sales channel fee", hint: "Commission of a marketplace or social shop (TikTok Shop, Amazon …) as a % of the order's net revenue." },
];

const cents = (c: number | undefined) => (c === undefined ? "" : (c / 100).toFixed(2));
const kg = (g: number | null | undefined) => (g === null || g === undefined ? "" : String(g / 1000));

export interface RuleFormOptions {
  currency: string;
  countries: string[];
  methods: string[];
  channels: string[];
  gateways: string[];
}

/** Add or edit one cost rule; "Test this rule" shows what it changes on the last 30 days before saving. */
export function CostRuleForm({ rule, options, disabled, formId = "rule-new" }: { rule?: CostRule; options: RuleFormOptions; disabled?: boolean; formId?: string }) {
  const [kind, setKind] = useState<RuleKind>(rule?.kind ?? "shipping");
  const [saved, saveAction, saving] = useActionState(saveCostRuleAction, {});
  const [preview, previewAction, previewing] = useActionState<PreviewState, FormData>(previewCostRuleAction, {});
  // The preview runs outside the form's own action, so testing a rule never clears what was typed.
  const formRef = useRef<HTMLFormElement>(null);
  const runPreview = () => {
    if (formRef.current) startTransition(() => previewAction(new FormData(formRef.current!)));
  };
  const c = options.currency;
  const id = (f: string) => `${formId}-${f}`;
  const listId = (f: string) => `${formId}-${f}-list`;
  const amountHelp = (
    <FieldHelp
      id={`${formId}-amounts`}
      steps={[
        <>Open your carrier&apos;s or 3PL&apos;s rate card or last invoice (PDF or the account portal).</>,
        <>Find the price for this zone and weight: the parcel base price goes in Fixed, any price per extra kilogram in Per kg.</>,
        <>Fuel or residential surcharges charged as a flat amount belong in Fixed too.</>,
      ]}
    />
  );
  return (
    <form ref={formRef} action={saveAction} className="grid gap-4 px-5 py-4" data-cost-rule-form={formId}>
      {rule ? <input type="hidden" name="id" value={rule.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr_110px]">
        <Field label="Cost" htmlFor={id("kind")}>
          <Select id={id("kind")} name="kind" value={kind} onChange={(e) => setKind(e.target.value as RuleKind)} disabled={disabled && !!rule}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name on receipts" htmlFor={id("name")} hint={KINDS.find((k) => k.value === kind)?.hint}>
          <Input id={id("name")} name="name" defaultValue={rule?.name} placeholder={kind === "shipping" ? "DHL Express zone 2" : kind === "gateway" ? "PayPal" : ""} required maxLength={120} />
        </Field>
        <Field label="Priority" htmlFor={id("priority")} hint="Lower wins">
          <Input id={id("priority")} name="priority" type="number" min="0" step="1" defaultValue={rule?.priority ?? 100} />
        </Field>
      </div>

      {kind === "shipping" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ship-to countries" htmlFor={id("countries")} hint="Two-letter codes or groups (EU, DACH, NORDICS, North America), separated by commas. Empty: every country.">
            <Input id={id("countries")} name="countries" defaultValue={rule?.countries.join(", ")} placeholder="DE, AT, CH" list={listId("countries")} />
            <datalist id={listId("countries")}>
              {options.countries.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <FieldHelp
              id={`${formId}-countries`}
              steps={[
                <>In Shopify admin open Settings › Shipping and delivery › your shipping profile.</>,
                <>Each shipping zone lists its countries: one rule per zone and carrier is usually enough.</>,
                <>Countries seen in your orders so far: {options.countries.length ? options.countries.join(", ") : "none synced yet"}.</>,
              ]}
            />
          </Field>
          <Field label="Carrier or shipping method contains" htmlFor={id("methods")} hint="Comma-separated, any case. Empty: every method.">
            <Input id={id("methods")} name="methods" defaultValue={rule?.methods.join(", ")} placeholder="DHL, Express" list={listId("methods")} />
            <datalist id={listId("methods")}>
              {options.methods.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <FieldHelp
              id={`${formId}-methods`}
              steps={[
                <>Open any order in Shopify admin: the shipping method title is under Delivery method (for example &quot;Standard&quot; or &quot;DHL Express Worldwide&quot;).</>,
                <>Names seen in your orders: {options.methods.length ? options.methods.join(", ") : "none synced yet"}.</>,
              ]}
            />
          </Field>
          <Field label="From kg (inclusive)" htmlFor={id("minKg")}>
            <Input id={id("minKg")} name="minKg" type="number" min="0" step="0.001" defaultValue={kg(rule?.minGrams)} placeholder="0" />
          </Field>
          <Field label="Up to kg (not inclusive)" htmlFor={id("maxKg")} hint="Empty: no upper limit. Orders without a weight only match rules without a band.">
            <Input id={id("maxKg")} name="maxKg" type="number" min="0" step="0.001" defaultValue={kg(rule?.maxGrams)} placeholder="2" />
          </Field>
        </div>
      ) : null}
      {kind === "gateway" ? (
        <Field label="Payment gateways" htmlFor={id("gateways")} hint="Shopify's gateway handles, comma-separated, e.g. shopify_payments, paypal.">
          <Input id={id("gateways")} name="gateways" defaultValue={rule?.gateways.join(", ")} placeholder="shopify_payments" list={listId("gateways")} required />
          <datalist id={listId("gateways")}>
            {options.gateways.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <FieldHelp
            id={`${formId}-gateways`}
            steps={[
              <>Shopify admin › Settings › Payments lists every provider you use.</>,
              <>For Shopify Payments, Manage › View payment rates shows your exact percentage and fixed fee.</>,
              <>Gateways seen in your orders: {options.gateways.length ? options.gateways.join(", ") : "none synced yet"}.</>,
            ]}
          />
        </Field>
      ) : null}
      {kind === "channel" ? (
        <Field label="Sales channels" htmlFor={id("channels")} hint="The channel name contains this, e.g. TikTok, Amazon.">
          <Input id={id("channels")} name="channels" defaultValue={rule?.channels.join(", ")} placeholder="TikTok" list={listId("channels")} required />
          <datalist id={listId("channels")}>
            {options.channels.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <FieldHelp
            id={`${formId}-channels`}
            steps={[
              <>Shopify admin › Orders: the Channel column shows where each order came from.</>,
              <>The commission rate is in the marketplace&apos;s seller centre (TikTok Shop: Finance › Fee details).</>,
              <>Channels seen in your orders: {options.channels.length ? options.channels.join(", ") : "none synced yet"}.</>,
            ]}
          />
        </Field>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {kind === "gateway" || kind === "channel" ? (
          <Field label="Percent" htmlFor={id("percent")} hint={kind === "gateway" ? "Of the order total incl. tax and shipping" : "Of the order's net revenue (ex tax)"}>
            <Input id={id("percent")} name="percent" type="number" min="0" max="100" step="0.0001" defaultValue={rule?.percent ?? ""} placeholder="2.9" />
          </Field>
        ) : null}
        <Field label={`${kind === "pick" ? "Fixed per order" : kind === "packaging" ? "Per order" : "Fixed"} (${c})`} htmlFor={id("fixed")}>
          <Input id={id("fixed")} name="fixed" type="number" min="0" step="0.01" defaultValue={cents(rule?.fixedCents)} placeholder="0.00" />
        </Field>
        {kind === "shipping" ? (
          <Field label={`Per kg (${c})`} htmlFor={id("perKg")}>
            <Input id={id("perKg")} name="perKg" type="number" min="0" step="0.01" defaultValue={cents(rule?.perKgCents)} placeholder="0.00" />
          </Field>
        ) : null}
        {kind === "shipping" || kind === "pick" || kind === "packaging" ? (
          <Field label={`Per item (${c})`} htmlFor={id("perItem")}>
            <Input id={id("perItem")} name="perItem" type="number" min="0" step="0.01" defaultValue={cents(rule?.perItemCents)} placeholder="0.00" />
          </Field>
        ) : null}
      </div>
      {kind === "shipping" ? amountHelp : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Applies from" htmlFor={id("from")} hint="Empty: every order, also old ones">
          <Input id={id("from")} name="effectiveFrom" type="date" defaultValue={rule?.effectiveFrom ?? ""} />
        </Field>
        <Field label="Applies until (inclusive)" htmlFor={id("to")} hint="Empty: no end">
          <Input id={id("to")} name="effectiveTo" type="date" defaultValue={rule?.effectiveTo ?? ""} />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <FormMessage state={saved.error || saved.message ? saved : preview.error ? preview : {}} />
        <Button type="button" variant="outline" onClick={runPreview} disabled={previewing}>
          {previewing ? "Testing…" : "Test this rule"}
        </Button>
        <Button type="submit" variant="primary" disabled={disabled || saving}>
          {saving ? "Saving…" : rule ? "Save changes" : "Save rule"}
        </Button>
      </div>
      {preview.preview ? <PreviewResult p={preview.preview} /> : null}
    </form>
  );
}

function PreviewResult({ p }: { p: NonNullable<PreviewState["preview"]> }) {
  const c = p.currency;
  return (
    <div className="grid gap-2 rounded-lg border border-border bg-surface-2 px-4 py-3 text-[13px]" role="status" data-rule-preview>
      <p className="font-medium text-fg">
        Last 30 days ({p.range.from} to {p.range.to}): this rule decides {p.matched} of {p.orders} orders and changes net profit by{" "}
        <span className={p.change < 0 ? "text-loss" : "text-profit"} data-preview-change>
          {p.change > 0 ? "+" : ""}{money(p.change, c, { cents: true })}
        </span>{" "}
        ({money(p.before, c, { cents: true })} → {money(p.after, c, { cents: true })}).
      </p>
      {p.samples.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <caption className="sr-only">Orders this rule matches</caption>
            <thead className="text-muted label">
              <tr>
                <th scope="col" className="py-1 text-left font-medium">Order</th>
                <th scope="col" className="py-1 text-left font-medium">How</th>
                <th scope="col" className="py-1 text-right font-medium">Now</th>
                <th scope="col" className="py-1 text-right font-medium">With rule</th>
              </tr>
            </thead>
            <tbody>
              {p.samples.map((s) => (
                <tr key={s.id} className="rule-t align-top">
                  <td className="py-1 pr-2 num">
                    {s.name} <span className="text-muted">{s.day}</span>
                  </td>
                  <td className="py-1 pr-2 text-fg-2">{s.detail}</td>
                  <td className="py-1 text-right num">{money(s.before, c, { cents: true })}</td>
                  <td className="py-1 text-right num">{money(s.after, c, { cents: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {p.missed.length ? (
        <p className="text-muted">
          Not matched, newest first: {p.missed.map((m) => `${m.name} (${m.why})`).join("; ")}.
        </p>
      ) : null}
    </div>
  );
}

/** One click: a payment fee rule from Shopify's published rates for a country and plan. */
export function ShopifyPaymentsPresetForm({ presets, disabled }: { presets: { country: string; currency: string; plans: Record<string, { percent: number; fixed: number }> }[]; disabled?: boolean }) {
  const [state, action, pending] = useActionState(addShopifyPaymentsRuleAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Store country" htmlFor="sp-country">
          <Select id="sp-country" name="country" disabled={disabled}>
            {presets.map((p) => (
              <option key={p.country} value={p.country}>
                {p.country} ({p.currency})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Shopify plan" htmlFor="sp-plan">
          <Select id="sp-plan" name="plan" disabled={disabled}>
            {["Basic", "Grow", "Advanced"].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="outline" disabled={disabled || pending}>
          {pending ? "Adding…" : "Add Shopify Payments rule"}
        </Button>
      </div>
      <ul className="grid gap-0.5 text-xs text-muted">
        {presets.map((p) => (
          <li key={p.country}>
            {p.country}: {Object.entries(p.plans).map(([plan, r]) => `${plan} ${r.percent}% + ${r.fixed.toFixed(2)}`).join(" · ")}
          </li>
        ))}
      </ul>
      <FieldHelp
        id="shopify-payments-rates"
        steps={[
          <>These are Shopify&apos;s published online rates for standard domestic cards (shopify.com pricing pages, checked 4 Dec 2026).</>,
          <>Premium and international cards cost more. Your exact rates: Shopify admin › Settings › Payments › Shopify Payments › Manage › View payment rates.</>,
          <>Edit the rule afterwards if your rates differ.</>,
        ]}
      />
      <FormMessage state={state} />
    </form>
  );
}

const CHANNELS = [
  { value: "all", label: "Every channel" },
  { value: "meta", label: "Meta" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "bing", label: "Microsoft (Bing)" },
  { value: "pinterest", label: "Pinterest" },
  { value: "other", label: "Other" },
];

export function ExpenseForm({ expense, currency, today, disabled, formId = "expense-new" }: { expense?: Expense; currency: string; today: string; disabled?: boolean; formId?: string }) {
  const [kind, setKind] = useState<Expense["kind"]>(expense?.kind ?? "fixed");
  const [state, action, pending] = useActionState<ActionState, FormData>(saveExpenseAction, {});
  const id = (f: string) => `${formId}-${f}`;
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      {expense ? <input type="hidden" name="id" value={expense.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Name" htmlFor={id("name")}>
          <Input id={id("name")} name="name" defaultValue={expense?.name} placeholder="Warehouse rent" required maxLength={120} />
        </Field>
        <Field label="Kind" htmlFor={id("kind")}>
          <Select id={id("kind")} name="kind" value={kind} onChange={(e) => setKind(e.target.value as Expense["kind"])}>
            <option value="fixed">Amount</option>
            <option value="ad_spend_pct">% of ad spend (agency)</option>
            <option value="revenue_pct">% of net revenue</option>
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {kind === "fixed" ? (
          <>
            <Field label={`Amount (${currency})`} htmlFor={id("amount")}>
              <Input id={id("amount")} name="amount" type="number" min="0" step="0.01" defaultValue={expense?.amount ?? ""} required />
            </Field>
            <Field label="Repeats" htmlFor={id("recurrence")} hint="Monthly and yearly amounts are spread over the days of the month or year">
              <Select id={id("recurrence")} name="recurrence" defaultValue={expense?.recurrence ?? "monthly"}>
                <option value="monthly">Every month</option>
                <option value="yearly">Every year</option>
                <option value="weekly">Every week</option>
                <option value="once">Once, on the first day</option>
              </Select>
            </Field>
          </>
        ) : (
          <>
            <Field label="Percent" htmlFor={id("percent")}>
              <Input id={id("percent")} name="percent" type="number" min="0" max="100" step="0.01" defaultValue={expense?.percent ?? ""} required />
            </Field>
            {kind === "ad_spend_pct" ? (
              <Field label="Of spend on" htmlFor={id("channel")}>
                <Select id={id("channel")} name="channel" defaultValue={expense?.channel ?? "all"}>
                  {CHANNELS.map((ch) => (
                    <option key={ch.value} value={ch.value}>
                      {ch.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </>
        )}
        <Field label="First day" htmlFor={id("start")}>
          <Input id={id("start")} name="startDate" type="date" defaultValue={expense?.startDate ?? today} required />
        </Field>
        <Field label="Last day (optional)" htmlFor={id("end")}>
          <Input id={id("end")} name="endDate" type="date" defaultValue={expense?.endDate ?? ""} />
        </Field>
      </div>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : expense ? "Save changes" : "Add expense"}
        </Button>
      </div>
    </form>
  );
}
