/**
 * Job runner: claims due jobs from the store, runs them, and retries failures with
 * exponential backoff (30 s, 1 min, 2 min ... capped at 1 h) up to MAX_JOB_ATTEMPTS. Provision jobs
 * never give up: their backoff is capped at 15 min and they retry until the instance exists.
 * Jobs live in the database, so a restart or redeploy loses nothing (and boot wakes them).
 */
import { Controller, MAX_JOB_ATTEMPTS, Reschedule, RETRY_FOREVER } from "./controller.js";
import type { Logger } from "./log.js";
import { errorText } from "./log.js";
import type { Store } from "./store.js";

export const backoffMs = (attempt: number, capMs = 3_600_000) => Math.min(capMs, 30_000 * 2 ** Math.min(20, Math.max(0, attempt - 1)));
/** Backoff cap for jobs that retry forever. */
export const FOREVER_CAP_MS = 15 * 60_000;

export class Worker {
  private timer?: NodeJS.Timeout;
  private sweepTimer?: NodeJS.Timeout;
  private busy = false;
  constructor(
    private readonly store: Store,
    private readonly controller: Controller,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Runs every due job once. Returns how many ran. */
  async tick(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      // A provision run can take a while (many API calls); the lock outlasts it.
      const jobs = await this.store.claimJobs(5, 10 * 60_000, this.now());
      for (const job of jobs) {
        const log = this.log.child({ job: job.id, kind: job.kind, customer: job.customerId, attempt: job.attempts });
        try {
          await this.controller.runJob(job);
          await this.store.completeJob(job.id);
        } catch (err) {
          if (err instanceof Reschedule) {
            await this.store.rescheduleJob(job.id, err.at);
            continue;
          }
          const message = errorText(err) ?? "unknown error";
          const forever = RETRY_FOREVER.has(job.kind);
          if (job.attempts >= MAX_JOB_ATTEMPTS && !forever) {
            log.error(`${job.kind} job failed, giving up (attempt ${job.attempts})`, { error: message });
            await this.store.failJob(job.id, message, null);
            await this.controller.jobFailed(job, message, true).catch((e) => log.error("failure handler failed", { err: e }));
            await this.controller.jobGaveUp(job, message).catch((e) => log.error("give-up handler failed", { err: e }));
          } else {
            const retryAt = new Date(this.now().getTime() + backoffMs(job.attempts, forever ? FOREVER_CAP_MS : undefined));
            log.warn(`${job.kind} job failed (attempt ${job.attempts}), will retry at ${retryAt.toISOString()}`, { error: message, retryAt: retryAt.toISOString() });
            await this.store.failJob(job.id, message, retryAt);
            await this.controller.jobFailed(job, message, false).catch((e) => log.error("failure handler failed", { err: e }));
          }
        }
      }
      return jobs.length;
    } finally {
      this.busy = false;
    }
  }

  start(intervalMs: number, sweepIntervalMs: number) {
    const loop = () => {
      this.tick()
        .catch((err) => this.log.error("worker tick failed", { err }))
        .finally(() => {
          this.timer = setTimeout(loop, intervalMs);
        });
    };
    loop();
    const sweep = () =>
      this.controller
        .sweep()
        .catch((err) => this.log.error("sweep failed", { err }))
        .finally(() => {
          this.sweepTimer = setTimeout(sweep, sweepIntervalMs);
        });
    this.sweepTimer = setTimeout(sweep, 60_000);
  }

  stop() {
    clearTimeout(this.timer);
    clearTimeout(this.sweepTimer);
  }
}
