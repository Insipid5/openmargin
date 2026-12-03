"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions";
import { createStoreAction, deleteStoreAction, setStoreCurrencyAction, fetchEcbNowAction, renameStoreAction, saveFxAction } from "@/app/store-actions";
import { ActionButton } from "@/components/action-button";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function AddStoreForm({ disabled }: { disabled?: boolean }) {
  const [state, action, pending] = useActionState(createStoreAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 pb-5 sm:grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_auto] sm:items-end">
      <Field label="Store name" htmlFor="store-name">
        <Input id="store-name" name="name" placeholder="e.g. My EU store" required maxLength={80} disabled={disabled} />
      </Field>
      <Field label="Currency" htmlFor="store-currency">
        <Input id="store-currency" name="currency" defaultValue="USD" maxLength={3} required className="uppercase" disabled={disabled} />
      </Field>
      <Field label="Timezone" htmlFor="store-timezone">
        <Input id="store-timezone" name="timezone" defaultValue="UTC" required disabled={disabled} />
      </Field>
      <Button type="submit" variant="primary" disabled={disabled || pending}>
        {pending ? "Adding…" : "Add store"}
      </Button>
      <div className="sm:col-span-4">
        <FormMessage state={state} />
        <p className="text-xs text-muted">Currency and timezone are replaced by the shop&apos;s own when you connect Shopify.</p>
      </div>
    </form>
  );
}

export function RenameStoreForm({ id, name, disabled }: { id: number; name: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(renameStoreAction, {});
  return (
    <form action={action} className="flex min-w-0 items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`rename-${id}`}>
        Name of store {id}
      </label>
      <Input id={`rename-${id}`} name="name" defaultValue={name} required maxLength={80} disabled={disabled} className="h-8 min-w-0" />
      <Button type="submit" variant="outline" size="sm" disabled={disabled || pending}>
        Rename
      </Button>
      {state.error ? (
        <span role="alert" className="text-xs text-loss">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

export function DeleteStoreForm({ id, name, disabled }: { id: number; name: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(deleteStoreAction, {} as ActionState);
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer text-loss hover:underline">Delete…</summary>
      <form action={action} className="mt-2 grid gap-2">
        <input type="hidden" name="id" value={id} />
        <p className="text-xs text-muted">Deletes {name} with all its synced data, connections, digest channels and API tokens. Other stores stay.</p>
        <label className="sr-only" htmlFor={`delete-${id}`}>
          Type DELETE to delete {name}
        </label>
        <div className="flex gap-2">
          <Input id={`delete-${id}`} name="confirm" placeholder="Type DELETE" autoComplete="off" disabled={disabled} className="h-8" />
          <Button type="submit" variant="danger" size="sm" disabled={disabled || pending}>
            Delete
          </Button>
        </div>
        <FormMessage state={state} />
      </form>
    </details>
  );
}

export function FxForm({
  reportingCurrency,
  currencies,
  rates,
  fxAuto,
  disabled,
}: {
  reportingCurrency: string;
  currencies: string[];
  rates: Record<string, number>;
  fxAuto: boolean;
  disabled?: boolean;
}) {
  const [state, action, pending] = useActionState(saveFxAction, {});
  const others = currencies.filter((c) => c !== reportingCurrency);
  return (
    <form action={action} className="grid gap-4 px-5 pb-5">
      <div className="grid gap-4 sm:grid-cols-[140px_1fr] sm:items-start">
        <Field label="Reporting currency" htmlFor="reportingCurrency" hint="For All stores.">
          <Input id="reportingCurrency" name="reportingCurrency" defaultValue={reportingCurrency} maxLength={3} required className="uppercase" disabled={disabled} />
        </Field>
        <div className="grid gap-2">
          <p className="text-[13px] font-medium">Rates</p>
          {others.length ? (
            <ul className="grid gap-2">
              {others.map((c) => (
                <li key={c} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <label htmlFor={`rate-${c}`} className="w-16 font-mono">
                    1 {c} =
                  </label>
                  <Input
                    id={`rate-${c}`}
                    name={`rate[${c}]`}
                    inputMode="decimal"
                    defaultValue={rates[c] ?? ""}
                    placeholder="rate"
                    className="h-8 w-28 font-mono"
                    disabled={disabled}
                    aria-label={`Value of 1 ${c} in ${reportingCurrency}`}
                  />
                  <span className="font-mono text-muted">{reportingCurrency}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">Every store reports in {reportingCurrency}: nothing to convert.</p>
          )}
          <p className="text-xs text-muted">Change the reporting currency and save first; then the rates are asked into it.</p>
        </div>
      </div>
      <label className="flex items-start gap-2.5 text-[13px]">
        <input type="checkbox" name="fxAuto" defaultChecked={fxAuto} disabled={disabled} className="mt-0.5 size-4 accent-[var(--profit)]" />
        <span>
          Fetch the European Central Bank&apos;s daily reference rates with the scheduled sync (from ecb.europa.eu, once or twice a day). Off by default; nothing
          else is sent anywhere. Currencies the ECB does not quote keep the rate typed in here.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save currency and rates"}
        </Button>
        <ActionButton action={fetchEcbNowAction} variant="outline" disabled={disabled}>
          Fetch ECB rates now
        </ActionButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/**
 * The store's reporting currency. `suggest` comes from a link (Connections: "change from EUR to RSD"):
 * the field is filled with it, marked and focused; nothing changes until the owner presses Change.
 */
export function StoreCurrencyForm({ id, currency, suggest, reason, disabled }: { id: number; currency: string; suggest?: string; reason?: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(setStoreCurrencyAction, {});
  const proposing = Boolean(suggest && suggest !== currency);
  return (
    <form action={action} className="grid gap-1" data-form={`store-currency-${id}`} data-suggested={proposing ? suggest : undefined}>
      <input type="hidden" name="id" value={id} />
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor={`store-currency-${id}`}>
          Currency of store {id}
        </label>
        <Input
          id={`store-currency-${id}`}
          name="currency"
          defaultValue={proposing ? suggest : currency}
          maxLength={3}
          required
          disabled={disabled}
          autoFocus={proposing}
          aria-describedby={proposing ? `store-currency-${id}-note` : undefined}
          className={`h-8 w-[72px] font-mono uppercase ${proposing ? "ring-2 ring-warn" : ""}`}
        />
        <Button type="submit" variant={proposing ? "primary" : "outline"} size="sm" disabled={disabled || pending}>
          {pending ? "Saving…" : "Change"}
        </Button>
      </div>
      {proposing ? (
        <p id={`store-currency-${id}-note`} className="max-w-[34ch] text-xs text-fg-2">
          From <span className="font-mono">{currency}</span> to <span className="font-mono">{suggest}</span>
          {reason ? `: ${reason}` : ""}. Press Change to save.
        </p>
      ) : null}
      <FormMessage state={state} />
    </form>
  );
}
