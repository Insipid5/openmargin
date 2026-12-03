"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useState } from "react";
import { savePixelSettingsAction } from "@/app/pixel-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";

const pre = "max-h-[420px] overflow-auto rounded-lg bg-surface-2 px-4 py-3 font-mono text-[11.5px] leading-relaxed whitespace-pre text-fg-2";

/** The generated custom pixel, with a copy button. */
export function PixelSnippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2 px-5 pb-5">
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="primary"
          onClick={async () => {
            await navigator.clipboard?.writeText(code).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy code"}
        </Button>
      </div>
      <pre className={pre} data-testid="pixel-snippet" tabIndex={0} aria-label="Custom pixel code">
        {code}
      </pre>
    </div>
  );
}

export function PixelSettingsForm({ origins, lookbackDays, disabled }: { origins: string[]; lookbackDays: number; disabled?: boolean }) {
  const [state, action, pending] = useActionState(savePixelSettingsAction, {});
  return (
    <form action={action} className="grid gap-4 px-5 pb-5">
      <Field
        label="Allowed shop addresses"
        htmlFor="pixel-origins"
        hint="One per line: your shop's own domain and its myshopify.com address, e.g. https://coffee.example and https://coffee.myshopify.com. Events from anywhere else are refused."
      >
        <Textarea id="pixel-origins" name="allowedOrigins" rows={3} defaultValue={origins.join("\n")} disabled={disabled} spellCheck={false} />
      </Field>
      <Field label="Lookback window (days)" htmlFor="pixel-lookback" hint="Visits older than this before an order get no credit. 1 to 90; 30 is common." className="max-w-56">
        <Input id="pixel-lookback" name="lookbackDays" type="number" min={1} max={90} defaultValue={lookbackDays} disabled={disabled} required />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
