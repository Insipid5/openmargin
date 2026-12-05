/** Runs `task` for every item, at most `concurrency` at a time; each gets at most `timeoutMs`. */
export async function forEachLimited<T, R>(
  items: readonly T[],
  concurrency: number,
  timeoutMs: number,
  task: (item: T) => Promise<R>,
): Promise<({ ok: true; value: R } | { ok: false; error: string })[]> {
  const out = new Array<{ ok: true; value: R } | { ok: false; error: string }>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)} s; it keeps running in the background`)), timeoutMs);
      });
      try {
        out[i] = { ok: true, value: await Promise.race([task(items[i]!), timeout]) };
      } catch (err) {
        out[i] = { ok: false, error: err instanceof Error ? err.message : String(err) };
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return out;
}

export type CronRow = { store: number; provider: string; status: string; records: number; message?: string };

/**
 * HTTP status and summary of a scheduled sync. One failing connector (an expired Meta token) must not
 * make the whole call fail while Shopify synced: schedulers treat a non-2xx answer as a crash and
 * retry or alert on it. So the answer is 200 with every connector's result, and 500 only when every
 * connector that ran failed (nothing synced at all). Skipped runs (one already running) are neither.
 */
export function cronOutcome(results: readonly CronRow[], strict = false): { status: 200 | 500; summary: { ok: number; failed: number; skipped: number; partial: boolean } } {
  const ok = results.filter((r) => r.status === "success").length;
  const failed = results.filter((r) => r.status === "error").length;
  const skipped = results.length - ok - failed;
  return { status: failed > 0 && (strict || ok === 0) ? 500 : 200, summary: { ok, failed, skipped, partial: failed > 0 && ok > 0 } };
}
