import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Work that was authorised without a browser session: an API token (read-only
 * /api/v1 and /api/mcp) or the cron secret (scheduled sync and digest). Data
 * loaders accept this in place of a session; nothing else does.
 *
 * `storeIds` are the stores this request may read ("all" for cron) and `storeId`
 * the one it reads now; both were checked when the context was created.
 */
export interface TrustedContext {
  via: "api-token" | "cron";
  tokenId?: number;
  storeIds: number[] | "all";
  storeId?: number;
}

const storage = new AsyncLocalStorage<TrustedContext>();

export function runTrusted<T>(ctx: TrustedContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

export function trustedContext(): TrustedContext | undefined {
  return storage.getStore();
}
