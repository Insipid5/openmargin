"use server";

import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { brand } from "@/config/brand";
import { getDb } from "@/db";
import { apiTokens, invites, userStores, users } from "@/db/schema";
import { endSessionsOfUsers, hashToken, requireOwner } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { emailSchema } from "@/lib/email";
import { env } from "@/lib/env";
import { getMailer } from "@/lib/notify/send";
import { requestOrigin } from "@/lib/origin";
import { listAllStores } from "@/lib/stores";
import type { ActionState } from "./actions";

/*
 * The team: invitations, roles and store access. Owner only. The owner's own
 * account cannot be changed or removed here (it is recovered with ADMIN_PASSWORD).
 */

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

const roleSchema = z.enum(["admin", "analyst"], { message: "Pick a role" });

/** "All stores", or the store ids ticked in the form (only stores that exist). */
async function storeAccess(form: FormData): Promise<{ allStores: boolean; storeIds: number[] }> {
  if (form.get("allStores") === "on") return { allStores: true, storeIds: [] };
  const known = new Set((await listAllStores()).map((s) => s.id));
  const storeIds = [...new Set(form.getAll("store").map((v) => Number(v)))].filter((id) => known.has(id)).sort((a, b) => a - b);
  return { allStores: false, storeIds };
}

export interface InviteState extends ActionState {
  /** The invitation link, shown once. */
  link?: string;
}

const EXPIRY_HOURS = [24, 72, 168] as const;

export async function createInviteAction(_: InviteState, form: FormData): Promise<InviteState> {
  try {
    const viewer = await requireOwner();
    if (!viewer.user) return { error: "Invitations need team accounts. Set ADMIN_PASSWORD and sign in as the owner first." };
    const role = roleSchema.parse(form.get("role"));
    const rawEmail = String(form.get("email") ?? "").trim();
    const email = rawEmail ? emailSchema.parse(rawEmail) : null;
    const hours = EXPIRY_HOURS.find((h) => String(h) === form.get("expires")) ?? 72;
    const access = await storeAccess(form);
    if (!access.allStores && !access.storeIds.length) return { error: "Pick at least one store, or All stores." };
    const db = await getDb();
    if (email) {
      const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (taken) return { error: "There is already an account with this email." };
    }
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + hours * 3_600_000);
    await db.insert(invites).values({ tokenHash: hashToken(token), email, role, allStores: access.allStores, storeIds: access.storeIds, createdBy: viewer.user.id, expiresAt });
    const link = `${await requestOrigin()}/invite/${token}`;
    await audit("invite.created", { detail: `${role}${email ? ` for ${email}` : ""}, ${access.allStores ? "all stores" : `stores ${access.storeIds.join(", ")}`}, expires in ${hours} h` });

    let sent = "";
    if (email && form.get("send") === "on") {
      const mailer = await getMailer();
      if (!mailer) sent = " Email is not set up (RESEND_API_KEY, BREVO_API_KEY or SMTP_URL), so copy the link and send it yourself.";
      else {
        try {
          const text = `${viewer.user.name} invited you to ${brand.name} as ${role === "admin" ? "an admin" : "an analyst"}.\n\nOpen this link to create your account (it works once and expires in ${hours} hours):\n${link}\n`;
          await mailer.sendMail({ from: env.smtpFrom ?? `${brand.name} <no-reply@localhost>`, to: [email], subject: `Your invitation to ${brand.name}`, text, html: `<p>${text.replace(/\n/g, "<br>")}</p>` });
          sent = ` Sent to ${email}.`;
        } catch (err) {
          sent = ` The email could not be sent (${errorMessage(err)}); copy the link instead.`;
        }
      }
    }
    revalidatePath("/team");
    return { ok: true, message: `Copy the link now: it is shown only once.${sent}`, link };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function revokeInviteAction(id: number): Promise<ActionState> {
  try {
    await requireOwner();
    const db = await getDb();
    await db.update(invites).set({ revokedAt: new Date() }).where(and(eq(invites.id, id), isNull(invites.usedAt)));
    await audit("invite.revoked", { detail: `invite ${id}` });
    revalidatePath("/team");
    return { ok: true, message: "Revoked. The link no longer works." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Role and store access of a team member. Takes effect on their next request. */
export async function updateMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireOwner();
    const id = z.coerce.number().int().parse(form.get("userId"));
    const role = roleSchema.parse(form.get("role"));
    const access = await storeAccess(form);
    const db = await getDb();
    const [member] = await db.select().from(users).where(eq(users.id, id));
    if (!member) return { error: "That account no longer exists." };
    if (member.role === "owner") return { error: "The owner's role and access cannot be changed." };
    await db.transaction(async (tx) => {
      await tx.update(users).set({ role, allStores: access.allStores }).where(eq(users.id, id));
      await tx.delete(userStores).where(eq(userStores.userId, id));
      if (!access.allStores && access.storeIds.length) await tx.insert(userStores).values(access.storeIds.map((storeId) => ({ userId: id, storeId })));
    });
    await audit("member.updated", { detail: `${member.email}: ${role}, ${access.allStores ? "all stores" : access.storeIds.length ? `stores ${access.storeIds.join(", ")}` : "no stores"}` });
    revalidatePath("/team");
    return { ok: true, message: `Saved. ${member.name} has the new access from their next click.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Removes an account: its sessions end and the API tokens it created are revoked. */
export async function removeMemberAction(id: number): Promise<ActionState> {
  try {
    await requireOwner();
    const db = await getDb();
    const [member] = await db.select().from(users).where(eq(users.id, id));
    if (!member) return { error: "That account no longer exists." };
    if (member.role === "owner") return { error: "The owner cannot be removed." };
    await endSessionsOfUsers([id]);
    await db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.createdBy, id), isNull(apiTokens.revokedAt)));
    await db.delete(users).where(eq(users.id, id));
    await audit("member.removed", { detail: member.email });
    revalidatePath("/team");
    return { ok: true, message: `${member.name} is removed and signed out everywhere.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
