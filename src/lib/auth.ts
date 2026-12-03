import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { brand } from "@/config/brand";
import { env, appSecret } from "@/lib/env";
import { cookieSecure } from "@/lib/cookie";
import { trustedContext } from "@/lib/request-context";
import { getDb } from "@/db";
import { sessions, userStores, users, type Role } from "@/db/schema";

export const SESSION_COOKIE = `${brand.slug}_session`;
/** Set between a correct password and the authenticator code. */
export const PENDING_COOKIE = `${brand.slug}_2fa`;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PENDING_TTL_MS = 5 * 60 * 1000;
/** lastSeenAt is written at most this often per session. */
const TOUCH_MS = 5 * 60 * 1000;

/**
 * demo:     public, read-only
 * password: team accounts exist, or ADMIN_PASSWORD is set so the first sign-in can create the owner
 * open:     local development without accounts or a password: everything is open
 * locked:   production without accounts and without ADMIN_PASSWORD; nothing is served
 */
export type AuthMode = "demo" | "password" | "open" | "locked";

export const isDemo = () => env.demo;

const globalForUsers = globalThis as unknown as { __usersExist?: boolean };

/** Whether any account exists. Once true it stays true for the process (the owner cannot be removed). */
export async function usersExist(): Promise<boolean> {
  if (globalForUsers.__usersExist) return true;
  const db = await getDb();
  const [row] = await db.select({ n: count() }).from(users);
  const exists = (row?.n ?? 0) > 0;
  if (exists) globalForUsers.__usersExist = true;
  return exists;
}

export async function authMode(): Promise<AuthMode> {
  if (env.demo) return "demo";
  if (env.adminPassword || (await usersExist())) return "password";
  return env.production ? "locked" : "open";
}

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  totpEnabled: boolean;
}

/**
 * Who is asking, and what they may see and do.
 * - user:      a signed-in team member
 * - open:      local development without accounts (acts as the owner)
 * - demo:      the public read-only demo
 * - api-token: a read-only API token (stores checked when the request came in)
 * - cron:      the scheduled sync and digest
 */
export interface Viewer {
  kind: "user" | "open" | "demo" | "api-token" | "cron";
  user: SessionUser | null;
  role: Role;
  /** Every store, or only `storeIds`. */
  allStores: boolean;
  storeIds: number[];
  /** May change settings, connections and data of the stores it can see. */
  canEdit: boolean;
  sessionId: string | null;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The viewer for this request, or null when nobody is signed in. Cached per server render. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const ctx = trustedContext();
  if (ctx) {
    const all = ctx.storeIds === "all";
    return { kind: ctx.via, user: null, role: "analyst", allStores: all, storeIds: all ? [] : (ctx.storeIds as number[]), canEdit: false, sessionId: null };
  }
  const mode = await authMode();
  if (mode === "demo") return { kind: "demo", user: null, role: "analyst", allStores: true, storeIds: [], canEdit: false, sessionId: null };
  if (mode === "open") return { kind: "open", user: null, role: "owner", allStores: true, storeIds: [], canEdit: true, sessionId: null };
  if (mode === "locked") return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  return userViewerForSession(hashToken(token));
});

export async function userViewerForSession(sessionId: string, now = new Date()): Promise<Viewer | null> {
  const db = await getDb();
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)));
  if (!row) return null;
  if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_MS) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, sessionId));
  }
  return viewerForUser(row.user, sessionId);
}

export async function viewerForUser(user: typeof users.$inferSelect, sessionId: string | null): Promise<Viewer> {
  const all = user.role === "owner" || user.allStores;
  const storeIds = all ? [] : await userStoreIds(user.id);
  return {
    kind: "user",
    user: { id: user.id, email: user.email, name: user.name, role: user.role, totpEnabled: user.totpEnabled },
    role: user.role,
    allStores: all,
    storeIds,
    canEdit: user.role === "owner" || user.role === "admin",
    sessionId,
  };
}

export async function userStoreIds(userId: number): Promise<number[]> {
  const db = await getDb();
  const rows = await db.select({ id: userStores.storeId }).from(userStores).where(eq(userStores.userId, userId));
  return rows.map((r) => r.id).sort((a, b) => a - b);
}

export async function isSignedIn(): Promise<boolean> {
  return (await getViewer()) !== null;
}

/**
 * For pages and data loaders: sends visitors to the login screen when a session is
 * required. Requests already authorised by an API token or the cron secret
 * (see request-context.ts) may read data without a session.
 */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

export class ReadOnlyError extends Error {
  constructor(message = "This is a read-only demo. Deploy your own copy to connect a store.") {
    super(message);
  }
}

/** For server actions that change a store's data or settings: owners and admins. */
export async function requireAdmin(): Promise<Viewer> {
  if (env.demo) throw new ReadOnlyError();
  const viewer = await getViewer();
  if (!viewer) throw new Error("Sign in to continue.");
  if (!viewer.canEdit) throw new ReadOnlyError("Your role is Analyst: you can view reports but not change anything. Ask an owner or admin.");
  return viewer;
}

/** For managing the team and the stores: the owner only (and local development without accounts). */
export async function requireOwner(): Promise<Viewer> {
  const viewer = await requireAdmin();
  if (viewer.role !== "owner") throw new ReadOnlyError("Only the owner can manage the team and the stores.");
  return viewer;
}

/** For pages that only the owner may open. */
export async function requireOwnerPage(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (viewer.role !== "owner" && viewer.kind !== "demo") redirect("/");
  return viewer;
}

async function cookieOptions(expires: Date) {
  const proto = (await headers()).get("x-forwarded-proto");
  return { httpOnly: true, sameSite: "lax" as const, secure: cookieSecure(proto), path: "/", expires };
}

/** Signs a user in on this browser: a new random session token, stored only as a hash. */
export async function startSession(userId: number, meta: { ip?: string; userAgent?: string } = {}) {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt, ip: meta.ip?.slice(0, 64) ?? null, userAgent: meta.userAgent?.slice(0, 200) ?? null });
  await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, userId));
  // Expired sessions are cleaned up now and then.
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, await cookieOptions(expiresAt));
  jar.delete(PENDING_COOKIE);
}

/** Signs this browser out: its session row is deleted, so a copied cookie stops working too. */
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  jar.delete(SESSION_COOKIE);
  if (!token || token.length > 100) return;
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

/** Ends every session of a user, optionally keeping one (the browser that asked). */
export async function endAllSessions(userId: number, keepSessionId?: string | null) {
  const db = await getDb();
  await db.delete(sessions).where(keepSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)) : eq(sessions.userId, userId));
}

export async function endSessionsOfUsers(ids: number[]) {
  if (!ids.length) return;
  const db = await getDb();
  await db.delete(sessions).where(inArray(sessions.userId, ids));
}

/* Between the password and the authenticator code: a short-lived signed cookie naming the user. */

function pendingSignature(payload: string) {
  return createHmac("sha256", createHash("sha256").update(`2fa:${appSecret()}`).digest()).update(payload).digest("base64url");
}

export async function setPendingSecondFactor(userId: number) {
  const expires = Date.now() + PENDING_TTL_MS;
  const payload = `${userId}.${expires}.${randomBytes(8).toString("base64url")}`;
  (await cookies()).set(PENDING_COOKIE, `${payload}.${pendingSignature(payload)}`, await cookieOptions(new Date(expires)));
}

export function readPendingValue(value: string | undefined, now = Date.now()): number | null {
  if (!value || value.length > 200) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const payload = parts.slice(0, 3).join(".");
  const expected = Buffer.from(pendingSignature(payload));
  const actual = Buffer.from(parts[3]!);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const userId = Number(parts[0]);
  if (!Number.isInteger(userId) || Number(parts[1]) < now) return null;
  return userId;
}

export async function pendingSecondFactorUser(): Promise<number | null> {
  return readPendingValue((await cookies()).get(PENDING_COOKIE)?.value);
}

export async function clearPendingSecondFactor() {
  (await cookies()).delete(PENDING_COOKIE);
}
