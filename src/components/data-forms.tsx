"use client";

import { useActionState } from "react";
import { addCostEntryAction, saveManualSpendAction } from "@/app/data-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

export function ManualSpendForm({ channels, today, currency, disabled }: { channels: { value: string; label: string }[]; today: string; currency: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(saveManualSpendAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Date" htmlFor="spend-date">
          <Input id="spend-date" name="date" type="date" defaultValue={today} max={today} required disabled={disabled} />
        </Field>
        <Field label="Channel" htmlFor="spend-channel">
          <Select id="spend-channel" name="channel" defaultValue="google" disabled={disabled}>
            {channels.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Spend" htmlFor="spend-amount">
          <Input id="spend-amount" name="spend" type="number" step="0.01" min="0" required disabled={disabled} />
        </Field>
        <Field label="Currency" htmlFor="spend-currency" hint={`Other than ${currency}: converted at the ECB rate of that day; the original amount is kept.`}>
          <Input id="spend-currency" name="currency" defaultValue={currency} maxLength={3} pattern="[A-Za-z]{3}" disabled={disabled} autoComplete="off" />
        </Field>
        <Field label="Conversions (optional)" htmlFor="spend-conv">
          <Input id="spend-conv" name="conversions" type="number" step="any" min="0" disabled={disabled} />
        </Field>
        <Field label="Conversion value (optional, same currency)" htmlFor="spend-value">
          <Input id="spend-value" name="conversionValue" type="number" step="0.01" min="0" disabled={disabled} />
        </Field>
      </div>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save spend"}
        </Button>
      </div>
    </form>
  );
}

export function CostEntryForm({ variants, today, currency, disabled }: { variants: { id: string; label: string }[]; today: string; currency: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(addCostEntryAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label="Variant" htmlFor="cost-variant">
          <Select id="cost-variant" name="variantId" required disabled={disabled}>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Effective from" htmlFor="cost-from" hint="Orders on or after this day use the cost.">
          <Input id="cost-from" name="effectiveFrom" type="date" defaultValue={today} required disabled={disabled} />
        </Field>
        <Field label={`Unit cost (${currency})`} htmlFor="cost-amount">
          <Input id="cost-amount" name="unitCost" type="number" step="0.01" min="0" required disabled={disabled} />
        </Field>
      </div>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Add cost"}
        </Button>
      </div>
    </form>
  );
}
