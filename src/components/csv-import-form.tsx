"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionState } from "@/app/actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";

/** Upload a CSV file or paste CSV text; the server action validates every row. */
export function CsvImportForm({
  action,
  id,
  label,
  placeholder,
  disabled,
  children,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  id: string;
  label: string;
  placeholder: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="grid gap-3 px-5 py-4">
      {children}
      <Field label="CSV file" htmlFor={`${id}-file`}>
        <Input id={`${id}-file`} name="file" type="file" accept=".csv,text/csv,text/plain" disabled={disabled} className="pt-1.5" />
      </Field>
      <Field label="Or paste CSV" htmlFor={`${id}-text`}>
        <Textarea id={`${id}-text`} name="csv" placeholder={placeholder} disabled={disabled} />
      </Field>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Importing…" : label}
        </Button>
      </div>
    </form>
  );
}
