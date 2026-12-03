"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { syncNowAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SyncButton({ disabled, disabledReason }: { disabled?: boolean; disabledReason?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="grid gap-1.5">
      <Button
        size="sm"
        variant="nav"
        className="w-full"
        disabled={disabled || pending}
        title={disabled ? disabledReason : undefined}
        onClick={() =>
          start(async () => {
            const res = await syncNowAction();
            setNote(res.error ?? res.message ?? null);
            // Give the first page a moment, then refresh the log and numbers.
            setTimeout(() => router.refresh(), 1500);
          })
        }
      >
        <RefreshCw className={cn(pending && "animate-spin")} aria-hidden />
        {pending ? "Syncing…" : "Sync now"}
      </Button>
      {note ? (
        <p role="status" className="text-xs text-[var(--nav-muted)]">
          {note}
        </p>
      ) : null}
    </div>
  );
}
