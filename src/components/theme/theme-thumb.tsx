import type { ThemeId, ThemeMode } from "@/themes/registry";
import { cn } from "@/lib/utils";

const BARS = [38, 52, 30, 64, 46, -14, 58, 72, 50, 80, 62, 88];

/**
 * A live miniature of the app in another theme: it sets data-theme/data-mode on
 * itself, so it is drawn with that theme's real tokens, not a screenshot.
 */
export function ThemeThumb({ theme, mode, className }: { theme: ThemeId; mode: ThemeMode; className?: string }) {
  return (
    <div
      aria-hidden
      data-theme={theme}
      data-mode={mode}
      className={cn("grid aspect-[16/10] grid-cols-[22%_1fr] overflow-hidden rounded-[10px] bg-[var(--bg)] ring-1 ring-black/5", className)}
    >
      <div className="flex flex-col gap-1.5 border-r border-[var(--nav-border)] bg-[var(--nav-bg)] p-2">
        <span className="mb-1 h-1.5 w-3/4 rounded-full bg-[var(--nav-fg)] opacity-90" />
        <span className="h-2.5 rounded-[3px] bg-[var(--nav-active-bg)]" />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-1 w-2/3 rounded-full bg-[var(--nav-muted)] opacity-60" />
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-[38%_1fr] gap-2 p-2.5">
        <Hero theme={theme} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="h-2 w-1/2 rounded-full bg-[var(--fg)] opacity-85" />
          <div className="flex flex-1 items-end gap-[2px] rounded-[6px] bg-[var(--surface)] p-1.5">
            {BARS.map((b, i) => (
              <span
                key={i}
                className="flex-1"
                style={{ height: `${Math.abs(b)}%`, background: b < 0 ? "var(--chart-loss)" : "var(--chart-profit)" }}
              />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-3 rounded-[3px] bg-[var(--surface)] shadow-[var(--rim)]" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Each theme's signature object in miniature: Till's receipt, Halo's ring, Meter's screen. */
function Hero({ theme }: { theme: ThemeId }) {
  if (theme === "halo") {
    return (
      <div className="grid place-items-center rounded-[8px] bg-[var(--surface)] shadow-[var(--rim)]">
        <span className="block aspect-square w-[78%] rounded-full bg-[conic-gradient(var(--chart-profit)_0_10%,transparent_10%_11%,var(--halo-c5)_11%_18%,transparent_18%_19%,var(--halo-c4)_19%_49%,transparent_49%_50%,var(--halo-c3)_50%_54%,transparent_54%_55%,var(--halo-c2)_55%_64%,transparent_64%_65%,var(--halo-c1)_65%_99%,transparent_99%)] [mask:radial-gradient(circle,transparent_58%,#000_59%)]" />
      </div>
    );
  }
  if (theme === "meter") {
    return (
      <div className="flex flex-col justify-between rounded-[6px] bg-[var(--screen)] p-1.5">
        <span className="h-2 w-3/4 bg-[radial-gradient(circle,var(--led)_45%,transparent_50%)] bg-[length:4px_4px]" />
        <span className="grid grid-cols-6 items-end gap-[2px]">
          {[2, 3, 1, 4, 3, 5].map((h, i) => (
            <span key={i} className="bg-[radial-gradient(circle,var(--led)_45%,transparent_50%)] bg-[length:4px_4px]" style={{ height: h * 6 }} />
          ))}
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-[3px] bg-[var(--paper)] px-1.5 py-2 shadow-sm">
      <span className="mx-auto mb-0.5 h-1 w-3/4 rounded-full bg-[var(--paper-ink)] opacity-80" />
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="flex justify-between gap-1">
          <span className="h-[3px] w-1/2 rounded-full bg-[var(--paper-muted)] opacity-70" />
          <span className="h-[3px] w-1/4 rounded-full bg-[var(--paper-muted)] opacity-70" />
        </span>
      ))}
      <span className="mx-auto mt-1 h-2.5 w-2/3 rounded-[2px] bg-[var(--paper-ink)]" />
      <span className="mt-auto h-2 w-full bg-[repeating-linear-gradient(90deg,var(--paper-ink)_0_1px,transparent_1px_3px)] opacity-80" />
    </div>
  );
}
