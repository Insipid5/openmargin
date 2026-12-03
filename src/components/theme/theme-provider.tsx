"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CHART_STYLE, MODE_COOKIE, THEME_COOKIE, THEME_COOKIE_MAX_AGE, type ChartStyle, type ThemeId, type ThemeMode } from "@/themes/registry";

interface ThemeState {
  theme: ThemeId;
  mode: ThemeMode;
  /** The install-wide default (what "Reset" goes back to). */
  instance: ThemeId;
  setTheme: (t: ThemeId) => void;
  setMode: (m: ThemeMode) => void;
  chart: ChartStyle;
}

const Ctx = createContext<ThemeState | null>(null);

function writeCookie(name: string, value: string) {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${name}=${value}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax${secure}`;
}

/**
 * Holds this browser's theme. The server already rendered <html data-theme data-mode>
 * from the cookies, so nothing changes on load (no flash). Switching writes the
 * cookie, swaps the attributes (tokens change at once) and refreshes the server
 * components so theme-specific signature components re-render.
 */
export function ThemeProvider({ initial, children }: { initial: { theme: ThemeId; mode: ThemeMode; instance: ThemeId }; children: ReactNode }) {
  const router = useRouter();
  const [theme, setThemeState] = useState(initial.theme);
  const [mode, setModeState] = useState(initial.mode);

  const setTheme = useCallback(
    (t: ThemeId) => {
      writeCookie(THEME_COOKIE, t);
      document.documentElement.dataset.theme = t;
      setThemeState(t);
      router.refresh();
    },
    [router],
  );
  const setMode = useCallback((m: ThemeMode) => {
    writeCookie(MODE_COOKIE, m);
    document.documentElement.dataset.mode = m;
    setModeState(m);
  }, []);

  const value = useMemo(
    () => ({ theme, mode, instance: initial.instance, setTheme, setMode, chart: CHART_STYLE[theme] }),
    [theme, mode, initial.instance, setTheme, setMode],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme needs <ThemeProvider>");
  return v;
}

/** Chart settings for the current theme; falls back to Till outside the provider (tests). */
export function useChartStyle(): ChartStyle {
  return useContext(Ctx)?.chart ?? CHART_STYLE.till;
}
