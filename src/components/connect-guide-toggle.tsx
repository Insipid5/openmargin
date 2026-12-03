"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { pendingDraft } from "@/lib/form-draft";
import { cn } from "@/lib/utils";

/**
 * `draftForm`: the data-form inside; opened by itself when that form's values come back after an app update.
 * `hashId`: opened by itself when the address ends in #<hashId> (a link such as "How to create a token").
 */
export function ConnectGuideToggle({
  label,
  defaultOpen,
  draftForm,
  hashId,
  children,
}: {
  label: string;
  defaultOpen?: boolean;
  draftForm?: string;
  hashId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads sessionStorage, which only exists after hydration
    if (draftForm && pendingDraft()?.form === `form:${draftForm}`) setOpen(true);
  }, [draftForm]);
  useEffect(() => {
    if (!hashId) return;
    const check = () => {
      if (window.location.hash === `#${hashId}`) setOpen(true);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [hashId]);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded text-[13px] font-medium text-fg hover:text-profit"
      >
        <ChevronDown className={cn("size-4 text-muted transition-transform", !open && "-rotate-90")} aria-hidden />
        {label}
      </button>
      {open ? children : null}
    </div>
  );
}
