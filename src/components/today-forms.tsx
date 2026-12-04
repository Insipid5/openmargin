"use client";

import { useActionState } from "react";
import { saveGoalAction } from "@/app/switch-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

/** The monthly net profit goal. Empty removes it. */
export function GoalForm({ goal, currency, disabled }: { goal: number | null; currency: string; disabled?: boolean }) {
  const [state, action, pending] = useActionState(saveGoalAction, {});
  return (
    <form action={action} className="grid gap-3 px-5 pb-4" data-form="goal">
      <Field
        label={`Monthly net profit goal (${currency})`}
        htmlFor="goal"
        hint="Net profit after every cost, ads and fixed costs included. Leave empty for no goal."
      >
        <Input
          id="goal"
          name="goal"
          type="number"
          step="1"
          inputMode="decimal"
          defaultValue={goal ?? ""}
          placeholder="e.g. 15000"
          disabled={disabled}
          className="max-w-56"
        />
      </Field>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save goal"}
        </Button>
      </div>
    </form>
  );
}
