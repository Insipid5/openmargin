import { productionConfigErrors } from "@/lib/config-check";

/** Node-only part of src/instrumentation.ts. */
export function checkConfigOnStart() {
  const errors = productionConfigErrors();
  if (errors.length) {
    for (const e of errors) console.error(`[config] ${e}`);
    console.error("[config] Refusing to start. See docs/environment.md.");
    process.exit(1);
  }
  const demo = process.env.DEMO === "true" || process.env.DEMO === "1";
  if (process.env.NODE_ENV !== "production" && !demo && !process.env.ADMIN_PASSWORD) {
    console.warn(
      "[auth] No ADMIN_PASSWORD: anyone who can reach this server can see your data and connect stores. `npm run dev` listens on 127.0.0.1 only; set ADMIN_PASSWORD before exposing it.",
    );
  }
}

/**
 * Opens the database (migrations, and the demo data in demo mode) right after start, so the
 * first visitor does not wait for it. The demo checks every 10 minutes whether its day has
 * changed and regenerates its data then, so the hosted demo stays current without a visit.
 */
export function warmUpDatabase() {
  if (process.env.NEXT_PHASE === "phase-production-build" || process.env.SKIP_DB_WARMUP === "true") return;
  const run = async () => {
    try {
      const { getDb } = await import("@/db");
      await getDb();
    } catch (err) {
      console.error("[db] could not open the database yet:", err instanceof Error ? err.message : err);
    }
  };
  void run();
  const demo = process.env.DEMO === "true" || process.env.DEMO === "1";
  if (demo) setInterval(run, 10 * 60_000).unref();
}
