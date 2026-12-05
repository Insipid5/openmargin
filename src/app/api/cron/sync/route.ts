import { NextResponse, type NextRequest } from "next/server";
import { asc } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { stores } from "@/db/schema";
import { scheduledFxRefresh } from "@/lib/fx";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { pruneOldData, prunePixelEvents } from "@/lib/privacy";
import { runSync } from "@/lib/sync";
import { cronOutcome, forEachLimited, type CronRow } from "@/lib/sync/sweep";
import { runScheduledNotifications } from "@/lib/notify/send";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Stores synced at the same time, and how long one store may take before the answer moves on. */
const STORE_CONCURRENCY = 4;
const STORE_TIMEOUT_MS = 4 * 60_000;

const errorOf = (err: unknown) => ({ status: "error", reason: err instanceof Error ? err.message : String(err) });

async function sweep(db: Db, strict = false) {
  const all = await db.select({ id: stores.id, name: stores.name }).from(stores).orderBy(asc(stores.id));
  const perStore = await forEachLimited(all, STORE_CONCURRENCY, STORE_TIMEOUT_MS, async (store) => {
    const results = await runSync(db, store.id, "cron");
    // The digest still goes out when a sync fails: a failing sync is one of the alerts.
    const notifications = await runScheduledNotifications(db, store.id).catch(errorOf);
    return { results, notifications };
  });
  const results = perStore.flatMap((r, i): CronRow[] =>
    r.ok ? r.value.results.map((x) => ({ ...x, store: all[i]!.id })) : [{ provider: "all", status: "error", records: 0, message: r.error, store: all[i]!.id }],
  );
  const notifications = perStore.map((r, i) => ({ store: all[i]!.id, ...(r.ok ? r.value.notifications : { status: "error", reason: r.error }) }));
  const outcome = cronOutcome(results, strict);
  const fx = await scheduledFxRefresh(db).catch(errorOf);
  // Retention: with DATA_RETENTION_DAYS set, older orders and ad rows are deleted after every scheduled sync.
  const retention = env.retentionDays ? await pruneOldData(db, env.retentionDays).catch(errorOf) : undefined;
  // Pixel events are always pruned (PIXEL_RETENTION_DAYS, default 400): the pixel endpoint is public.
  const pixel = await prunePixelEvents(db, env.pixelRetentionDays).catch(errorOf);
  return { outcome, body: { ...outcome.summary, results, notifications, fx, retention, pixel } };
}

const globalForCron = globalThis as unknown as { __cronSweep?: Promise<unknown> };

/**
 * Scheduled sync, then the daily digest and alerts when due. Requires `Authorization: Bearer <CRON_SECRET>`.
 * Stores run four at a time, each given up to 4 minutes before the answer moves on. The answer is 200
 * with per-connector results even when some connectors failed (`partial: true`), and 500 only when every
 * connector failed; with `?strict=1`, 500 when any connector failed. With `?async=1`
 * the sweep starts in the background and the answer is 202 at once (one sweep at a time).
 */
async function handle(req: NextRequest) {
  if (!env.cronSecret) {
    return NextResponse.json({ error: "Set CRON_SECRET to enable scheduled syncs." }, { status: 503 });
  }
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !safeEqual(token, env.cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (env.demo) return NextResponse.json({ results: [], note: "Demo mode: nothing to sync." });

  const db = await getDb();
  const async = ["1", "true"].includes(req.nextUrl.searchParams.get("async") ?? "");
  if (async) {
    if (globalForCron.__cronSweep) return NextResponse.json({ started: false, note: "A sweep is already running." }, { status: 202, headers: { "Cache-Control": "no-store" } });
    globalForCron.__cronSweep = sweep(db)
      .then((r) => {
        if (r.outcome.summary.failed) console.error("[cron] scheduled sync finished with errors", JSON.stringify(r.body.results.filter((x) => x.status === "error")));
      })
      .catch((err) => console.error("[cron] scheduled sync failed:", err instanceof Error ? err.message : err))
      .finally(() => (globalForCron.__cronSweep = undefined));
    return NextResponse.json({ started: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }
  // 200 with every connector's result, also when one of them failed (an expired Meta token while
  // Shopify synced); 500 only when nothing synced at all. See cronOutcome.
  const strict = ["1", "true"].includes(req.nextUrl.searchParams.get("strict") ?? "");
  const { outcome, body } = await sweep(db, strict);
  return NextResponse.json(body, { status: outcome.status, headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
