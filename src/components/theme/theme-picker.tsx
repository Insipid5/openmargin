"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";
import { setInstanceThemeAction, type ActionState } from "@/app/actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { THEME_IDS, THEMES } from "@/themes/registry";
import { cn } from "@/lib/utils";
import { MODE_OPTIONS } from "./theme-switch";
import { useTheme } from "./theme-provider";
import { ThemeThumb } from "./theme-thumb";

/** Settings > Appearance: theme cards with live previews, colour mode, and the install default. */
export function ThemePicker({ canSetDefault }: { canSetDefault: boolean }) {
  const { theme, mode, instance, setTheme, setMode } = useTheme();
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-5 px-5 pb-5">
      <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
        {THEME_IDS.map((id) => {
          const t = THEMES[id];
          const on = theme === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setTheme(id)}
              className={cn(
                "group grid content-start gap-3 rounded-[calc(var(--radius-panel)-2px)] border p-2.5 text-left transition-colors",
                on ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-border hover:border-border-strong",
              )}
            >
              <ThemeThumb theme={id} mode={mode} />
              <span className="grid gap-0.5 px-1 pb-1">
                <span className="flex items-center justify-between gap-2 text-[14px] font-semibold">
                  {t.name}
                  {on ? <Check className="size-4 text-[var(--primary)]" aria-hidden /> : null}
                </span>
                <span className="text-[12.5px] leading-snug text-muted">{t.description}</span>
                {!t.complete ? <span className="mt-1 text-[12px] text-muted">Preview: uses Till&rsquo;s receipts until its own pieces ship.</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="radiogroup" aria-label="Colour mode" className="flex rounded-[var(--radius-control)] border border-border bg-surface p-0.5">
          {MODE_OPTIONS.map(({ mode: m, label, icon: Icon }) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 text-[13px] font-medium text-fg-2 hover:text-fg",
                mode === m && "bg-primary text-on-primary hover:text-on-primary",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="grid justify-items-end gap-1">
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
            <span>
              Default for this install: <span className="font-medium text-fg">{THEMES[instance].name}</span>
            </span>
            <Button
              type="button"
              size="sm"
              disabled={!canSetDefault || pending || theme === instance}
              title={canSetDefault ? undefined : "The read-only demo cannot change the install default."}
              onClick={() => start(async () => setState(await setInstanceThemeAction(theme)))}
            >
              Make {THEMES[theme].name} the default
            </Button>
          </div>
          <FormMessage state={state} />
        </div>
      </div>
      <p className="text-[12.5px] text-muted">
        Your choice is saved in this browser. The install default applies to browsers that have not picked one; the DEFAULT_THEME environment variable sets it
        before anyone does.
      </p>
    </div>
  );
}
