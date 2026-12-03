import "server-only";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { apiTokens, users } from "@/db/schema";
import { getViewer, userStoreIds } from "@/lib/auth";
import { env } from "@/lib/env";
import { clientKey } from "@/lib/login-throttle";
import { RateLimiter } from "@/lib/rate-limit";
import { runTrusted } from "@/lib/request-context";
import { listAllStores, NoStoreAccessError, withStore } from "@/lib/stores";
import { ApiInputError } from "./service";
import { hashApiToken, looksLikeApiToken, tokenFromRequest } from "./tokens";

const NO_STORE = { "Cache-Control": "no-store" };

const globalForLimiter = globalThis as unknown as { __apiLimiter?: RateLimiter };
const limiter = (globalForLimiter.__apiLimiter ??= new RateLimiter(env.apiRateLimit));

export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export interface VerifiedToken {
  id: number;
  /** The token's own store, or null for an all-stores token. */
  storeId: number | null;
  /** Stores it may read now: its scope, narrowed to what its creator can still see. */
  storeIds: number[];
}

/**
 * Looks up an API token by its hash. Null when unknown or revoked, or when the
 * account that created it is gone. Its stores are worked out on every request,
 * so taking a store away from a person also takes it away from their tokens.
 */
export async function verifyApiToken(token: string): Promise<VerifiedToken | null> {
  if (!looksLikeApiToken(token)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ id: apiTokens.id, storeId: apiTokens.storeId, createdBy: apiTokens.createdBy })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashApiToken(token)), isNull(apiTokens.revokedAt)));
  if (!row) return null;
  let storeIds = (await listAllStores()).map((s) => s.id);
  if (row.createdBy !== null) {
    const [creator] = await db.select({ role: users.role, allStores: users.allStores }).from(users).where(eq(users.id, row.createdBy));
    if (!creator || creator.role === "analyst") return null;
    if (creator.role !== "owner" && !creator.allStores) {
      const own = new Set(await userStoreIds(row.createdBy));
      storeIds = storeIds.filter((id) => own.has(id));
    }
  }
  if (row.storeId !== null) storeIds = storeIds.filter((id) => id === row.storeId);
  // Record use at most once a minute.
  const now = new Date();
  await db
    .update(apiTokens)
    .set({ lastUsedAt: now })
    .where(and(eq(apiTokens.id, row.id), or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, new Date(now.getTime() - 60_000)))));
  return { id: row.id, storeId: row.storeId, storeIds };
}

/** ?store=<id> from the query string; undefined when absent. */
function requestedStore(req: NextRequest): number | undefined | "invalid" {
  const raw = req.nextUrl.searchParams.get("store");
  if (raw === null || raw === "") return undefined;
  return /^\d{1,9}$/.test(raw) ? Number(raw) : "invalid";
}

/**
 * Read-only API access: a valid API token (Bearer header, or `?token=` where
 * `allowQueryToken` is set for spreadsheet CSV links), or a signed-in browser session.
 * The public demo serves its generated data without a token. Anything else gets 401.
 */
export async function withApiAuth(req: NextRequest, opts: { allowQueryToken?: boolean }, handler: () => Promise<Response>): Promise<Response> {
  // Counted before the token check, so guessing tokens is limited too.
  const turn = limiter.take(clientKey(req.headers));
  if (!turn.ok) {
    return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(turn.retryAfterSec) } });
  }
  const token = tokenFromRequest(req.headers, req.nextUrl, Boolean(opts.allowQueryToken));
  const run = async () => {
    try {
      return await handler();
    } catch (err) {
      if (err instanceof ApiInputError) return jsonError(400, err.message);
      if (err instanceof NoStoreAccessError) return jsonError(403, "No access to that store.");
      console.error("[api]", err);
      return jsonError(500, "Something went wrong.");
    }
  };
  const store = requestedStore(req);
  if (store === "invalid") return jsonError(400, "store must be a store id (see /api/v1/stores).");
  if (token) {
    const verified = await verifyApiToken(token);
    if (verified === null) return jsonError(401, "Invalid or revoked API token.");
    if (store !== undefined && !verified.storeIds.includes(store)) return jsonError(403, "This token cannot read that store.");
    const storeId = store ?? (verified.storeId !== null && verified.storeIds.includes(verified.storeId) ? verified.storeId : verified.storeIds[0]);
    if (storeId === undefined) return jsonError(403, "This token has no store it may read.");
    return runTrusted({ via: "api-token", tokenId: verified.id, storeIds: verified.storeIds, storeId }, run);
  }
  if (await getViewer()) {
    if (store === undefined) return run();
    try {
      return await withStore(store, run);
    } catch (err) {
      if (err instanceof NoStoreAccessError) return jsonError(403, "No access to that store.");
      throw err;
    }
  }
  return jsonError(401, "Send an API token: Authorization: Bearer om_… (create one under Settings › API & MCP).");
}

/** Query parameters as a plain object. */
export function queryObject(req: NextRequest): Record<string, string> {
  return Object.fromEntries(req.nextUrl.searchParams);
}
