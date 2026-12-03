import "server-only";
import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { getDb } from "@/db";
import { auditLog, users } from "@/db/schema";
import { getViewer } from "@/lib/auth";
import { clientKey } from "@/lib/login-throttle";

/**
 * The audit log: sign-ins (and failed ones), sign-outs, and every change to
 * settings, connections, costs, the team and the stores. With DATA_RETENTION_DAYS
 * set it is pruned with the other logs. Never holds passwords, tokens or codes.
 */
export async function audit(action: string, opts: { detail?: string; storeId?: number | null; userId?: number | null; actor?: string | null } = {}) {
  try {
    const viewer = opts.userId === undefined ? await getViewer().catch(() => null) : null;
    const userId = opts.userId !== undefined ? opts.userId : (viewer?.user?.id ?? null);
    const actor = opts.actor !== undefined ? opts.actor : (viewer?.user?.email ?? (viewer?.kind === "open" ? "local (no accounts)" : null));
    let ip: string | null = null;
    try {
      ip = clientKey(await headers());
    } catch {
      // Outside a request (cron jobs): no address.
    }
    const db = await getDb();
    await db.insert(auditLog).values({ action, userId, actor, storeId: opts.storeId ?? null, detail: opts.detail?.slice(0, 500) ?? null, ip });
  } catch (err) {
    // Auditing must never break the action it records.
    console.error("[audit] could not record", action, err instanceof Error ? err.message : err);
  }
}

export async function listAudit(limit = 200) {
  const db = await getDb();
  return db
    .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, actor: auditLog.actor, storeId: auditLog.storeId, detail: auditLog.detail, ip: auditLog.ip, userName: users.name })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(limit);
}
