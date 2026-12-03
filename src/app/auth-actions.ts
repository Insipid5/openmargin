"use server";

import { and, count, eq, gt, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { invites, userStores, users } from "@/db/schema";
import { brand } from "@/config/brand";
import {
  clearPendingSecondFactor,
  endAllSessions,
  endSession,
  getViewer,
  hashToken,
  pendingSecondFactorUser,
  setPendingSecondFactor,
  startSession,
  usersExist,
} from "@/lib/auth";
import { audit } from "@/lib/audit";
import { encrypt, safeEqual } from "@/lib/crypto";
import { appSecret, env } from "@/lib/env";
import { emailSchema } from "@/lib/email";
import { clientKey, KNOWN_DEVICE_TTL_MS, LoginThrottle, signKnownDevice, verifyKnownDevice } from "@/lib/login-throttle";
import { cookieSecure } from "@/lib/cookie";
import { dummyHash, hashPassword, passwordProblem, verifyPassword } from "@/lib/password";
import { decryptSecret } from "@/lib/secrets";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUrl, useRecoveryCode, verifyTotp } from "@/lib/totp";
import type { ActionState } from "./actions";

/*
 * Sign-in, two-factor, invitations, account settings and the ADMIN_PASSWORD
 * recovery path. Every failure is slowed down per client address + account (queued, so
 * parallel requests from one address do not get around it) and per account (not queued, and
 * skipped on a browser that has signed in to that account before), then written to the audit
 * log. Nobody can push the owner out by guessing at their email: the right answer is never locked out.
 */

const globalForThrottle = globalThis as unknown as { __loginThrottle?: LoginThrottle; __accountThrottle?: LoginThrottle };
/** Per address + account: three free tries, then a doubling wait. */
const throttle = (globalForThrottle.__loginThrottle ??= new LoginThrottle());
/** Per account from every address: slows a distributed guess at one account. Each attempt waits on its own. */
const accountThrottle = (globalForThrottle.__accountThrottle ??= new LoginThrottle({ freeFailures: 10, baseDelayMs: 500, maxDelayMs: 10_000 }));

const DEVICE_COOKIE = `${brand.slug}_device`;

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

async function requestMeta() {
  const h = await headers();
  return { ip: clientKey(h), userAgent: h.get("user-agent") ?? undefined };
}

/** Whether this browser has signed in to `account` before (a signed cookie set on success). */
async function knownDevice(account: string): Promise<boolean> {
  return verifyKnownDevice((await cookies()).get(DEVICE_COOKIE)?.value, account, appSecret());
}

/** Marks this browser as a known device of `account` (after a full sign-in). */
async function rememberDevice(account: string) {
  const proto = (await headers()).get("x-forwarded-proto");
  (await cookies()).set(DEVICE_COOKIE, signKnownDevice(account, appSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(proto),
    path: "/",
    expires: new Date(Date.now() + KNOWN_DEVICE_TTL_MS),
  });
}

/**
 * Runs `check` in the throttle queue for this address + account, after the account's own delay
 * (skipped for a known device); records the outcome.
 */
async function throttled<T>(keys: { client: string; account: string; trusted?: boolean }, check: () => Promise<{ ok: boolean; value: T }>): Promise<T> {
  const a = await throttle.enter(keys.client);
  try {
    if (!keys.trusted) await accountThrottle.wait(keys.account);
    const result = await check();
    if (result.ok) {
      throttle.succeed(keys.client);
      accountThrottle.succeed(keys.account);
    } else {
      throttle.fail(keys.client);
      accountThrottle.fail(keys.account);
      await new Promise((r) => setTimeout(r, 300));
    }
    return result.value;
  } finally {
    a.done();
  }
}

const WRONG = "That email and password do not match an account.";

/**
 * Email + password. With no account yet, ADMIN_PASSWORD creates the owner (the
 * bootstrap); afterwards it is not a login anymore, only the recovery path.
 */
export async function loginAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (env.demo) return { error: "The demo has no accounts." };
  const meta = await requestMeta();
  const parsedEmail = emailSchema.safeParse(form.get("email"));
  const password = String(form.get("password") ?? "").slice(0, 500);
  if (!parsedEmail.success) return { error: parsedEmail.error.issues[0]?.message };
  const email = parsedEmail.data;
  const keys = { client: `${meta.ip}|${email}`, account: email, trusted: await knownDevice(email) };
  const db = await getDb();

  if (!(await usersExist())) {
    if (!env.adminPassword) return { error: "Set the ADMIN_PASSWORD environment variable, then restart." };
    // Before an owner exists, any email works, so the guesses are slowed per address alone.
    const ok = await throttled({ client: `${meta.ip}|bootstrap`, account: "bootstrap" }, async () => {
      const match = safeEqual(password, env.adminPassword!);
      return { ok: match, value: match };
    });
    if (!ok) {
      await audit("signin.failed", { userId: null, actor: email, detail: "first sign-in" });
      return { error: "That is not the admin password. The first sign-in uses ADMIN_PASSWORD from the server's environment." };
    }
    // The first account is the owner. Its password starts as ADMIN_PASSWORD; change it under Your account.
    const passwordHash = await hashPassword(password);
    const created = await db.transaction(async (tx) => {
      const [row] = await tx.select({ n: count() }).from(users);
      if ((row?.n ?? 0) > 0) return null;
      const [u] = await tx.insert(users).values({ email, name: email.split("@")[0]!, passwordHash, role: "owner", allStores: true }).returning();
      return u ?? null;
    });
    if (!created) return { error: "An account was just created. Sign in with it." };
    await audit("owner.created", { userId: created.id, actor: email, detail: "first sign-in with ADMIN_PASSWORD" });
    await startSession(created.id, meta);
    await rememberDevice(email);
    await audit("signin", { userId: created.id, actor: email });
    redirect("/");
  }

  const user = await throttled(keys, async () => {
    const [u] = await db.select().from(users).where(eq(users.email, email));
    const ok = await verifyPassword(password, u?.passwordHash ?? (await dummyHash()));
    return { ok: Boolean(u && ok), value: u && ok ? u : null };
  });
  if (!user) {
    await audit("signin.failed", { userId: null, actor: email });
    return { error: WRONG };
  }
  if (user.totpEnabled) {
    await setPendingSecondFactor(user.id);
    redirect("/login/verify");
  }
  await startSession(user.id, meta);
  await rememberDevice(user.email);
  await audit("signin", { userId: user.id, actor: user.email });
  redirect("/");
}

/** Second step: an authenticator code or a recovery code. */
export async function verifySecondFactorAction(_: ActionState, form: FormData): Promise<ActionState> {
  const userId = await pendingSecondFactorUser();
  if (!userId) return { error: "This sign-in has expired. Start again with your email and password." };
  const meta = await requestMeta();
  const code = String(form.get("code") ?? "").trim().slice(0, 40);
  const db = await getDb();
  const [pending] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  const trusted = pending ? await knownDevice(pending.email) : false;
  const result = await throttled({ client: `${meta.ip}|2fa:${userId}`, account: `2fa:${userId}`, trusted }, async () => {
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    if (!u?.totpEnabled || !u.totpSecret) return { ok: false, value: null };
    const step = verifyTotp(decryptSecret(u.totpSecret), code, { lastStep: u.totpLastStep });
    if (step !== null) {
      // Conditional update: two requests with the same code cannot both pass.
      const won = await db
        .update(users)
        .set({ totpLastStep: step })
        .where(and(eq(users.id, u.id), u.totpLastStep === null ? isNull(users.totpLastStep) : eq(users.totpLastStep, u.totpLastStep)))
        .returning({ id: users.id });
      return { ok: won.length > 0, value: won.length ? { user: u, via: "authenticator app" } : null };
    }
    const remaining = useRecoveryCode(u.recoveryCodes, code);
    if (remaining) {
      await db.update(users).set({ recoveryCodes: remaining }).where(eq(users.id, u.id));
      return { ok: true, value: { user: u, via: `recovery code (${remaining.length} left)` } };
    }
    return { ok: false, value: null };
  });
  if (!result) {
    await audit("signin.failed", { userId, actor: null, detail: "wrong two-factor code" });
    return { error: "That code is not correct. Use the 6-digit code from your authenticator app, or one of your recovery codes." };
  }
  await startSession(result.user.id, meta);
  await rememberDevice(result.user.email);
  await audit("signin", { userId: result.user.id, actor: result.user.email, detail: `two-factor: ${result.via}` });
  redirect("/");
}

export async function cancelSecondFactorAction() {
  await clearPendingSecondFactor();
  redirect("/login");
}

export async function logoutAction() {
  const viewer = await getViewer();
  await endSession();
  if (viewer?.user) await audit("signout", { userId: viewer.user.id, actor: viewer.user.email });
  redirect("/login");
}

/** Ends every session of the signed-in user, this browser included. */
export async function logoutEverywhereAction() {
  const viewer = await getViewer();
  if (viewer?.user) {
    await endAllSessions(viewer.user.id);
    await audit("signout.everywhere", { userId: viewer.user.id, actor: viewer.user.email });
  }
  await endSession();
  redirect("/login");
}

async function requireUser() {
  const viewer = await getViewer();
  if (!viewer?.user) throw new Error("Sign in with an account to change it.");
  const db = await getDb();
  const [user] = await db.select().from(users).where(eq(users.id, viewer.user.id));
  if (!user) throw new Error("Sign in with an account to change it.");
  return { viewer, user, db };
}

const nameSchema = z.string().trim().min(1, "Enter a name").max(80);

export async function updateProfileAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { user, db } = await requireUser();
    const name = nameSchema.parse(form.get("name"));
    await db.update(users).set({ name }).where(eq(users.id, user.id));
    await audit("account.profile");
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Needs the current password. Ends every other session of this account. */
export async function changePasswordAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { viewer, user, db } = await requireUser();
    const meta = await requestMeta();
    const current = String(form.get("current") ?? "");
    const next = String(form.get("password") ?? "");
    if (next !== String(form.get("confirm") ?? "")) return { error: "The new passwords do not match." };
    const problem = passwordProblem(next, { email: user.email });
    if (problem) return { error: problem };
    const ok = await throttled({ client: `${meta.ip}|${user.email}`, account: user.email, trusted: true }, async () => {
      const match = await verifyPassword(current, user.passwordHash);
      return { ok: match, value: match };
    });
    if (!ok) return { error: "Your current password is not correct." };
    await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, user.id));
    await endAllSessions(user.id, viewer.sessionId);
    await audit("account.password", { detail: "other sessions signed out" });
    return { ok: true, message: "Password changed. Every other browser was signed out." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export interface TotpSetupState extends ActionState {
  secret?: string;
  uri?: string;
}

/** Step 1 of 2FA: a new secret, stored encrypted but not active until a code from it is confirmed. */
export async function startTotpAction(): Promise<TotpSetupState> {
  try {
    const { user, db } = await requireUser();
    if (user.totpEnabled) return { error: "Two-factor sign-in is already on. Turn it off first to move it to a new device." };
    const secret = generateTotpSecret();
    await db.update(users).set({ totpSecret: encrypt(secret, appSecret()), totpLastStep: null }).where(eq(users.id, user.id));
    return { ok: true, secret, uri: otpauthUrl(secret, user.email, brand.name) };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export interface RecoveryCodesState extends ActionState {
  codes?: string[];
}

/** Step 2 of 2FA: a code from the app turns it on and returns ten recovery codes, shown once. */
export async function confirmTotpAction(_: RecoveryCodesState, form: FormData): Promise<RecoveryCodesState> {
  try {
    const { user, db } = await requireUser();
    if (!user.totpSecret || user.totpEnabled) return { error: "Start the set-up again." };
    const step = verifyTotp(decryptSecret(user.totpSecret), String(form.get("code") ?? ""));
    if (step === null) return { error: "That code is not correct. Check the time on your phone and try the next code." };
    const codes = generateRecoveryCodes();
    await db.update(users).set({ totpEnabled: true, totpLastStep: step, recoveryCodes: codes.map(hashRecoveryCode) }).where(eq(users.id, user.id));
    await audit("account.2fa.on");
    return { ok: true, message: "Two-factor sign-in is on.", codes };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Needs the password. */
export async function disableTotpAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { user, db } = await requireUser();
    if (!(await verifyPassword(String(form.get("password") ?? ""), user.passwordHash))) return { error: "Your password is not correct." };
    await db.update(users).set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] }).where(eq(users.id, user.id));
    await audit("account.2fa.off");
    revalidatePath("/account");
    return { ok: true, message: "Two-factor sign-in is off." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** New recovery codes replace the old ones. Needs the password. */
export async function regenerateRecoveryCodesAction(_: RecoveryCodesState, form: FormData): Promise<RecoveryCodesState> {
  try {
    const { user, db } = await requireUser();
    if (!user.totpEnabled) return { error: "Turn on two-factor sign-in first." };
    if (!(await verifyPassword(String(form.get("password") ?? ""), user.passwordHash))) return { error: "Your password is not correct." };
    const codes = generateRecoveryCodes();
    await db.update(users).set({ recoveryCodes: codes.map(hashRecoveryCode) }).where(eq(users.id, user.id));
    await audit("account.2fa.recovery-codes");
    return { ok: true, message: "New recovery codes. The old ones no longer work.", codes };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Opens an invitation link: creates the account with the invited role and stores, then signs in. */
export async function acceptInviteAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (env.demo) return { error: "The demo has no accounts." };
  const meta = await requestMeta();
  const token = String(form.get("token") ?? "").slice(0, 100);
  let userId: number;
  let email: string;
  try {
    const name = nameSchema.parse(form.get("name"));
    email = emailSchema.parse(form.get("email"));
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) return { error: "The passwords do not match." };
    const problem = passwordProblem(password, { email });
    if (problem) return { error: problem };
    const passwordHash = await hashPassword(password);
    const db = await getDb();
    const created = await db.transaction(async (tx) => {
      // Single use: the invitation is claimed by the same statement that checks it.
      const [invite] = await tx
        .update(invites)
        .set({ usedAt: new Date() })
        .where(and(eq(invites.tokenHash, hashToken(token)), isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
        .returning();
      if (!invite) throw new Error("This invitation link has expired or was already used. Ask for a new one.");
      if (invite.email && invite.email !== email) throw new Error(`This invitation is for ${invite.email}.`);
      const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (taken) throw new Error("There is already an account with this email. Sign in instead.");
      const [u] = await tx.insert(users).values({ email, name, passwordHash, role: invite.role, allStores: invite.allStores }).returning();
      if (!invite.allStores && invite.storeIds.length) {
        await tx
          .insert(userStores)
          .values(invite.storeIds.map((storeId) => ({ userId: u!.id, storeId })))
          .onConflictDoNothing();
      }
      return { user: u!, invite };
    });
    userId = created.user.id;
    await audit("invite.accepted", { userId, actor: email, detail: `role ${created.invite.role}` });
  } catch (err) {
    return { error: errorMessage(err) };
  }
  await startSession(userId, meta);
  await rememberDevice(email);
  await audit("signin", { userId, actor: email });
  redirect("/");
}

/**
 * The recovery path: with ADMIN_PASSWORD from the server's environment, the owner's
 * password is reset, their two-factor sign-in turned off and every session of theirs ended.
 */
export async function recoverOwnerAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (env.demo) return { error: "The demo has no accounts." };
  if (!env.adminPassword) return { error: "Recovery needs the ADMIN_PASSWORD environment variable. Set it on the server and restart." };
  const meta = await requestMeta();
  try {
    const email = emailSchema.parse(form.get("email"));
    const next = String(form.get("password") ?? "");
    if (next !== String(form.get("confirm") ?? "")) return { error: "The new passwords do not match." };
    const problem = passwordProblem(next, { email });
    if (problem) return { error: problem };
    const db = await getDb();
    const owner = await throttled({ client: `${meta.ip}|recover`, account: `recover|${email}` }, async () => {
      const [u] = await db.select().from(users).where(and(eq(users.email, email), eq(users.role, "owner")));
      const ok = safeEqual(String(form.get("adminPassword") ?? ""), env.adminPassword!) && Boolean(u);
      return { ok, value: ok ? u! : null };
    });
    if (!owner) {
      await audit("owner.recover.failed", { userId: null, actor: email });
      return { error: "The admin password or the owner's email is not correct." };
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(next), totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] })
      .where(eq(users.id, owner.id));
    await endAllSessions(owner.id);
    await audit("owner.recovered", { userId: owner.id, actor: owner.email, detail: "password reset with ADMIN_PASSWORD; two-factor off; sessions ended" });
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect("/login?recovered=1");
}
