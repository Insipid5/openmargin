"use client";

import { CalendarDays } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { shortDay } from "@/lib/format";
import { cn } from "@/lib/utils";

const PRESETS = [7, 30, 90] as const;

export function DateRangePicker({ from, to, preset, today }: { from: string; to: string; preset: number | null; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from, to });
  const ref = useRef<HTMLDivElement>(null);

  // A new range from the URL resets the draft (during render, not in an effect).
  const [shown, setShown] = useState({ from, to });
  if (shown.from !== from || shown.to !== to) {
    setShown({ from, to });
    setDraft({ from, to });
  }
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.code === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  function go(next: Record<string, string | null>) {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    router.push(`${pathname}?${q}`, { scroll: false });
  }

  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return (
    <div className="flex items-center gap-3" ref={ref}>
      <span className="hidden text-[13px] text-muted sm:inline">
        {shortDay(from, !sameYear)} – {shortDay(to, true)}
      </span>
      <div role="group" aria-label="Date range" className="flex gap-0.5 rounded-[var(--radius-control)]">
        {PRESETS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={preset === d}
            onClick={() => go({ range: String(d), from: null, to: null })}
            className={cn(
              "h-9 rounded-[var(--radius-control)] px-3 text-[13.5px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg",
              preset === d && "bg-primary text-on-primary hover:bg-primary hover:text-on-primary",
            )}
          >
            {d}d
          </button>
        ))}
        <button
          type="button"
          aria-expanded={open}
          aria-pressed={preset === null}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-[13.5px] font-medium text-fg-2 hover:bg-surface-2 hover:text-fg",
            preset === null && "bg-primary text-on-primary hover:bg-primary hover:text-on-primary",
          )}
        >
          <CalendarDays className="size-3.5" aria-hidden />
          Custom
        </button>
      </div>
      {open ? (
        <div className="relative">
          <form
            className="absolute top-6 right-0 z-40 grid w-64 gap-3 rounded-[var(--radius-panel)] bg-surface p-4 shadow-[var(--shadow-pop)]"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.from && draft.to && draft.from <= draft.to) {
                go({ from: draft.from, to: draft.to, range: null });
                setOpen(false);
              }
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="range-from">From</Label>
              <Input id="range-from" type="date" max={today} value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="range-to">To</Label>
              <Input id="range-to" type="date" max={today} value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
            </div>
            <Button type="submit" variant="primary" disabled={!draft.from || !draft.to || draft.from > draft.to}>
              Apply range
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
