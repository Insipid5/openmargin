import "server-only";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { getDb } from "@/db";
import { instance } from "@/db/schema";
import { env } from "@/lib/env";
import { DEFAULT_THEME, isThemeId, isThemeMode, MODE_COOKIE, THEME_COOKIE, type ThemeId, type ThemeMode } from "./registry";

/**
 * The install-wide default: Settings (saved by an admin), else DEFAULT_THEME, else Till.
 * Not secret, so it is read without a session (the login page needs it too).
 */
export const instanceTheme = cache(async (): Promise<ThemeId> => {
  try {
    const db = await getDb();
    const [row] = await db.select({ theme: instance.theme }).from(instance).where(eq(instance.id, 1));
    if (isThemeId(row?.theme)) return row.theme;
  } catch {
    // No database yet (first start, misconfiguration): fall through to the env default.
  }
  return envTheme();
});

export function envTheme(): ThemeId {
  return isThemeId(env.defaultTheme) ? env.defaultTheme : DEFAULT_THEME;
}

/** This browser's theme and mode: its cookies, else the install default and the system mode. */
export const currentTheme = cache(async (): Promise<{ theme: ThemeId; mode: ThemeMode; instance: ThemeId }> => {
  const jar = await cookies();
  const instance = await instanceTheme();
  const t = jar.get(THEME_COOKIE)?.value;
  const m = jar.get(MODE_COOKIE)?.value;
  return { theme: isThemeId(t) ? t : instance, mode: isThemeMode(m) ? m : "system", instance };
});
