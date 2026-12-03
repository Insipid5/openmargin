import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { asc } from "drizzle-orm";
import { cache } from "react";
import { cookies } from "next/headers";
import { brand } from "@/config/brand";
import { getDb } from "@/db";
import { stores, type Store } from "@/db/schema";
import { requireViewer, type Viewer } from "@/lib/auth";
import { trustedContext } from "@/lib/request-context";

/*
 * Which store a request reads and writes. Every data loader and server action asks
 * `currentStoreId()`, which only ever returns a store the viewer may see:
 *   1. a store picked with `withStore()` (the combined "All stores" view), checked again there;
 *   2. the store an API token request was checked for (request-context.ts);
 *   3. the store picked in the sidebar switcher (a cookie), if the viewer may see it;
 *   4. otherwise the viewer's first store.
 * A viewer without any store gets NoStoreAccessError, never another store's data.
 */

export const STORE_COOKIE = `${brand.slug}_store`;

export class NoStoreAccessError extends Error {
  constructor() {
    super("You do not have access to any store yet. Ask the owner to give you access.");
    this.name = "NoStoreAccessError";
  }
}

/** Every store of the install, oldest first. No access check: for internal use (cron, migrations, team admin). */
export async function listAllStores(): Promise<Store[]> {
  const db = await getDb();
  return db.select().from(stores).orderBy(asc(stores.id));
}

export function viewerCanSee(viewer: Viewer, storeId: number): boolean {
  return viewer.allStores || viewer.storeIds.includes(storeId);
}

/** The stores this viewer may see. */
export const visibleStores = cache(async (): Promise<Store[]> => {
  const viewer = await requireViewer();
  const all = await listAllStores();
  return all.filter((s) => viewerCanSee(viewer, s.id));
});

const scope = new AsyncLocalStorage<number>();

const selectedStoreId = cache(async (): Promise<number> => {
  const visible = await visibleStores();
  const ctx = trustedContext();
  if (ctx?.storeId !== undefined) {
    if (!visible.some((s) => s.id === ctx.storeId)) throw new NoStoreAccessError();
    return ctx.storeId;
  }
  if (!visible.length) throw new NoStoreAccessError();
  if (ctx) return visible[0]!.id;
  const picked = Number((await cookies()).get(STORE_COOKIE)?.value);
  return visible.find((s) => s.id === picked)?.id ?? visible[0]!.id;
});

/** The store this request works on (see above). Requires a viewer. */
export async function currentStoreId(): Promise<number> {
  const forced = scope.getStore();
  if (forced !== undefined) return forced;
  return selectedStoreId();
}

export async function currentStore(): Promise<Store> {
  const id = await currentStoreId();
  return (await visibleStores()).find((s) => s.id === id)!;
}

/** Runs `fn` with another store as the current one, after checking the viewer may see it. */
export async function withStore<T>(storeId: number, fn: () => Promise<T>): Promise<T> {
  const visible = await visibleStores();
  if (!visible.some((s) => s.id === storeId)) throw new NoStoreAccessError();
  return scope.run(storeId, fn);
}
