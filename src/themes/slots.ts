import "server-only";
import type { ThemeId } from "./registry";
import { currentTheme } from "./server";
import type { Slots } from "./slot-types";
import { haloSlots } from "./halo/slots";
import { meterSlots } from "./meter/slots";
import { tillSlots } from "./till/slots";

/**
 * Signature components per theme. To give a theme its own version of a slot, add
 * it here (e.g. halo: { OverviewHero: HaloOverviewHero }). Anything left out uses Till's.
 */
const REGISTRY: Record<ThemeId, Partial<Slots>> = {
  till: tillSlots,
  halo: haloSlots,
  meter: meterSlots,
};

export function slotsFor(theme: ThemeId): Slots {
  return { ...tillSlots, ...REGISTRY[theme] };
}

/** The signature components for this request's theme. */
export async function themeSlots(): Promise<Slots> {
  return slotsFor((await currentTheme()).theme);
}
