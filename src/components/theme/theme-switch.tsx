"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_IDS, THEMES, type ThemeMode } from "@/themes/registry";
import { cn } from "@/lib/utils";
import { useTheme } from "./theme-provider";

export const MODE_OPTIONS: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "system", label: "System", icon: Monitor },
];

/** Compact theme and mode switch for the sidebar. The full picker is in Settings. */
export function ThemeQuickSwitch() {
  const { theme, mode, setTheme, setMode } = useTheme();
  return (
    <div className="flex items-center justify-between gap-2">
      <div role="radiogroup" aria-label="Theme" className="flex items-center gap-1.5">
        {THEME_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={theme === id}
            aria-label={THEMES[id].name}
            title={THEMES[id].name}
            onClick={() => setTheme(id)}
            className={cn(
              "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-[var(--nav-bg)] transition-shadow",
              theme === id ? "ring-2 ring-[var(--nav-fg)]" : "ring-1 ring-[var(--nav-muted)]/40 hover:ring-[var(--nav-fg)]/70",
            )}
          >
            <span data-theme={id} data-mode={mode} className="block size-[18px] overflow-hidden rounded-full bg-[conic-gradient(var(--primary)_0_50%,var(--paper)_50%_75%,var(--bg)_75%)]" />
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Colour mode" className="flex items-center rounded-[var(--radius-control)] bg-black/15 p-0.5">
        {MODE_OPTIONS.map(({ mode: m, label, icon: Icon }) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            aria-label={`${label} mode`}
            title={`${label} mode`}
            onClick={() => setMode(m)}
            className={cn(
              "grid size-7 place-items-center rounded-[calc(var(--radius-control)-2px)] text-[var(--nav-muted)] hover:text-[var(--nav-fg)]",
              mode === m && "bg-[var(--nav-active-bg)] text-[var(--nav-active-fg)]",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}
