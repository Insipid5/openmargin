/**
 * Theme registry. Client-safe: no server imports.
 *
 * A theme is three things:
 *   1. a token set: src/themes/tokens/<id>.css, scoped to [data-theme="<id>"] (colours via
 *      light-dark(), so one block covers light, dark and system);
 *   2. chart and motion settings that cannot be CSS (CHART_STYLE below);
 *   3. optional signature components: src/themes/<id>/slots.tsx, registered in
 *      src/themes/slots.ts. Any slot a theme leaves out falls back to Till's.
 */
import { brand } from "@/config/brand";

export const THEME_IDS = ["till", "halo", "meter"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const DEFAULT_THEME: ThemeId = "till";

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  /** One line for the picker. */
  description: string;
  /** False until the theme's own signature components exist (it borrows Till's meanwhile). */
  complete: boolean;
  /**
   * Where Overview puts the hero slot: "side" = a sticky column beside the chart and figures
   * (Till's receipt), "top" = a full-width band above them (Halo's ring, Meter's readout).
   * heroHoldsChart: the hero draws the daily chart passed to it, so the page does not repeat it.
   */
  overview: { hero: "side" | "top"; heroHoldsChart: boolean };
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  till: {
    id: "till",
    name: "Till",
    description: "Thermal receipts on Klein blue. Every day closes with a printed slip; red stamps only for losses.",
    complete: true,
    overview: { hero: "side", heroHoldsChart: false },
  },
  halo: {
    id: "halo",
    name: "Halo",
    description: "Frosted glass on porcelain. Revenue is a full ring; every cost carves a grey slice and the jade arc left glowing is your profit.",
    complete: true,
    overview: { hero: "top", heroHoldsChart: true },
  },
  meter: {
    id: "meter",
    name: "Meter",
    description: "An aluminium instrument: dot-matrix profit readout, a needle for MER against break-even, faders for products. Orange means danger.",
    complete: true,
    overview: { hero: "top", heroHoldsChart: false },
  },
};

export const THEME_COOKIE = `${brand.slug}-theme`;
export const MODE_COOKIE = `${brand.slug}-mode`;
/** One year: the choice belongs to this browser until it changes it. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const isThemeId = (v: unknown): v is ThemeId => typeof v === "string" && (THEME_IDS as readonly string[]).includes(v);
export const isThemeMode = (v: unknown): v is ThemeMode => typeof v === "string" && (THEME_MODES as readonly string[]).includes(v);

/**
 * Chart settings Recharts takes as props (colours and dash patterns are CSS tokens,
 * see --chart-* in the token files).
 */
export interface ChartStyle {
  /** Corner radius of bars, in px. */
  barRadius: number;
  /** Gap between bars as Recharts barCategoryGap. */
  barGap: string;
  /** Curve of line series. */
  curve: "monotone" | "linear" | "step";
  /** Fill profit bars with a vertical gradient from --chart-profit-hi to --chart-profit (Halo's lit bars). */
  profitGradient: boolean;
  /** Width of the ad spend line, in px. */
  spendWidth: number;
}

export const CHART_STYLE: Record<ThemeId, ChartStyle> = {
  till: { barRadius: 0, barGap: "18%", curve: "monotone", profitGradient: false, spendWidth: 2 },
  halo: { barRadius: 5, barGap: "34%", curve: "monotone", profitGradient: true, spendWidth: 1.75 },
  meter: { barRadius: 1, barGap: "46%", curve: "step", profitGradient: false, spendWidth: 1.5 },
};
