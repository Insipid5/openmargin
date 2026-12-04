"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Generated code with a copy button (the Google Ads Script). */
export function CodeBox({ code, label, testId }: { code: string; label: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid min-w-0 gap-2">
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
          {copied ? "Copied" : "Copy script"}
        </Button>
      </div>
      <pre
        className="max-h-[360px] min-w-0 overflow-auto rounded-lg bg-surface-2 px-4 py-3 font-mono text-[11.5px] leading-relaxed whitespace-pre text-fg-2"
        data-testid={testId}
        tabIndex={0}
        aria-label={label}
      >
        {code}
      </pre>
    </div>
  );
}
