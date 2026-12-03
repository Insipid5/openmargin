"use client";

import { useState, type ReactNode } from "react";
import type { ActionState } from "@/app/actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";

/** A button that runs one server action and shows its result underneath. */
export function ActionButton({
  action,
  children,
  confirmText,
  disabled,
  variant = "outline",
  title,
}: {
  action: () => Promise<ActionState>;
  children: ReactNode;
  confirmText?: string;
  disabled?: boolean;
  variant?: "outline" | "danger" | "primary" | "ghost";
  title?: string;
}) {
  const [state, setState] = useState<ActionState>({});
  const [pending, setPending] = useState(false);
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant={variant}
        title={title}
        disabled={disabled || pending}
        onClick={async () => {
          if (confirmText && !confirm(confirmText)) return;
          setPending(true);
          setState(await action());
          setPending(false);
        }}
      >
        {pending ? "Working…" : children}
      </Button>
      <FormMessage state={state} />
    </div>
  );
}
