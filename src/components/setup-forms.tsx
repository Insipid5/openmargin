"use client";

import { useActionState } from "react";
import { saveStoreBasicsAction } from "@/app/switch-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

/** Step 1: currency and time zone, as the reports should use them. */
export function StoreBasicsForm({ currency, timezone, disabled }: { currency: string; timezone: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(saveStoreBasicsAction, {});
  return (
    <form action={action} className="grid gap-3" data-form="store-basics">
      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <Field label="Currency" htmlFor="setup-currency" hint="The shop's currency in Shopify.">
          <Input
            id="setup-currency"
            name="currency"
            defaultValue={currency}
            maxLength={3}
            pattern="[A-Za-z]{3}"
            required
            disabled={disabled}
            autoComplete="off"
          />
        </Field>
        <Field
          label="Time zone"
          htmlFor="setup-timezone"
          hint="An IANA name such as Europe/Berlin or America/New_York. Days start at midnight here, like Shopify's reports."
        >
          <Input id="setup-timezone" name="timezone" defaultValue={timezone} required disabled={disabled} autoComplete="off" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
