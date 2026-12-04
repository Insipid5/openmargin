import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { storePrefs, type SetupState, type StorePrefs } from "@/db/schema";
import { currentStoreId } from "@/lib/stores";

const DEFAULTS = (storeId: number): StorePrefs => ({ storeId, monthlyProfitGoal: null, homePage: "overview", setup: {}, updatedAt: new Date(0) });

/** The preferences of one store (defaults when none are saved). No access check: callers pass a checked store. */
export async function prefsFor(storeId: number): Promise<StorePrefs> {
  const db = await getDb();
  const [row] = await db.select().from(storePrefs).where(eq(storePrefs.storeId, storeId));
  return row ?? DEFAULTS(storeId);
}

/** The current store's preferences (requires a viewer, like every loader). */
export async function getPrefs(): Promise<StorePrefs> {
  return prefsFor(await currentStoreId());
}

/** Saves some preferences of a store, keeping the rest. Callers check admin rights. */
export async function savePrefs(storeId: number, patch: Partial<Pick<StorePrefs, "monthlyProfitGoal" | "homePage" | "setup">>) {
  const db = await getDb();
  const now = new Date();
  await db
    .insert(storePrefs)
    .values({ storeId, ...patch, updatedAt: now })
    .onConflictDoUpdate({ target: storePrefs.storeId, set: { ...patch, updatedAt: now } });
}

/** Merges a change into the saved setup state. */
export async function updateSetupState(storeId: number, change: (s: SetupState) => SetupState) {
  const current = await prefsFor(storeId);
  await savePrefs(storeId, { setup: change(current.setup ?? {}) });
}
