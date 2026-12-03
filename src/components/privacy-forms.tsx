"use client";

import { useActionState } from "react";
import { deleteDataAction, eraseCustomerAction } from "@/app/privacy-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

export function EraseCustomerForm({ disabled }: { disabled?: boolean }) {
  const [state, action, pending] = useActionState(eraseCustomerAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Shopify customer ID" htmlFor="erase-customer" hint="The number at the end of the customer's URL in the Shopify admin. Their orders keep amounts and products but no longer link to a customer.">
        <Input id="erase-customer" name="customerId" inputMode="numeric" placeholder="7234567890123" required disabled={disabled} autoComplete="off" />
      </Field>
      <Button type="submit" variant="danger" disabled={disabled || pending}>
        {pending ? "Erasing…" : "Erase customer"}
      </Button>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteDataForm({ disabled }: { disabled?: boolean }) {
  const [state, action, pending] = useActionState(deleteDataAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="What to delete" htmlFor="delete-scope">
        <Select id="delete-scope" name="scope" defaultValue="data" disabled={disabled}>
          <option value="data">Synced data (orders, products, ad rows, logs)</option>
          <option value="everything">Everything, including connections and settings</option>
        </Select>
      </Field>
      <Field label="Type DELETE to confirm" htmlFor="delete-confirm" hint="This cannot be undone.">
        <Input id="delete-confirm" name="confirm" placeholder="DELETE" required disabled={disabled} autoComplete="off" />
      </Field>
      <Button type="submit" variant="danger" disabled={disabled || pending}>
        {pending ? "Deleting…" : "Delete"}
      </Button>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
