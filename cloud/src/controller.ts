/**
 * The business logic: webhook events -> customer state, and the jobs that create, check and
 * delete instances on Railway. Every job step is safe to run again: it records Railway ids as
 * soon as it gets them and looks resources up by name before creating them.
 */
import { randomUUID } from "node:crypto";
import { RESERVED_VARS, type Config, type Plan } from "./config.js";
import { instanceCronSecret, randomString, randomToken, sha256 } from "./crypto.js";
import type { Logger } from "./log.js";
import { templates, type Mail, type Mailer } from "./mail.js";
import type { SubscriptionEvent } from "./polar.js";
import { RailwayError, type RailwayApi } from "./railway.js";
import type { Customer, CustomerStatus, Job, Store } from "./store.js";

export const PG_MOUNT = "/var/lib/postgresql/data";
export const MAX_JOB_ATTEMPTS = 8;
/**
 * Job kinds that never give up: a paying customer's instance is retried (capped backoff) until it
 * exists. At MAX_JOB_ATTEMPTS the owner gets one alert; the job keeps going.
 */
export const RETRY_FOREVER = new Set<Job["kind"]>(["provision"]);
const DAY = 86_400_000;
const HEALTH_POLL_MS = 30_000;
/** Customers handled at once by the hourly sweep. */
export const SWEEP_CONCURRENCY = 10;

export type HttpGet = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{ status: number }>;

export const defaultHttp: HttpGet = async (url, init) => {
  const res = await fetch(url, { method: init?.method ?? "GET", headers: init?.headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  await res.body?.cancel();
  return { status: res.status };
};

/** Thrown by a job to be run again later without counting as a failure. */
export class Reschedule extends Error {
  constructor(readonly at: Date) {
    super("reschedule");
  }
}

export interface Deps {
  cfg: Config;
  store: Store;
  railway: RailwayApi;
  mailer: Mailer;
  log: Logger;
  http?: HttpGet;
  now?: () => Date;
}

const RUNNING: CustomerStatus[] = ["active", "cancel_scheduled", "pending_deletion"];

export class Controller {
  private readonly http: HttpGet;
  private readonly now: () => Date;
  constructor(private readonly d: Deps) {
    this.http = d.http ?? defaultHttp;
    this.now = d.now ?? (() => new Date());
  }

  private get cfg() {
    return this.d.cfg;
  }

  planFor(productId: string): Plan | "unknown" {
    return this.cfg.products.get(productId) ?? "unknown";
  }

  // ---------------------------------------------------------------- webhook events

  async handleEvent(ev: SubscriptionEvent): Promise<void> {
    const log = this.d.log.child({ event: ev.type, subscription: ev.subscriptionId });
    let c = await this.d.store.bySubscription(ev.subscriptionId);

    if (c?.lastEventAt && ev.timestamp < c.lastEventAt) {
      log.info("stale event ignored", { customer: c.id });
      return;
    }

    const revoked = ev.type === "subscription.revoked" || (ev.status === "canceled" && ev.type !== "subscription.uncanceled");
    const paying = ev.status === "active" || ev.status === "trialing";

    if (!c) {
      if (revoked) {
        log.info("revocation for unknown subscription ignored");
        return;
      }
      // A returning customer whose old instance is still waiting for deletion gets it back.
      const old = (await this.d.store.byPolarCustomer(ev.customerId)).find((x) => x.status === "pending_deletion" || x.status === "cancel_scheduled");
      if (old && paying) {
        await this.d.store.cancelJobs(old.id, ["deprovision"]);
        c = await this.d.store.updateCustomer(old.id, {
          subscriptionId: ev.subscriptionId,
          status: "active",
          deleteAfter: undefined,
          lastEventAt: ev.timestamp,
          currentPeriodEnd: ev.currentPeriodEnd,
        });
        log.info("instance reattached to new subscription", { customer: c.id });
        await this.applyProduct(c, ev);
        return;
      }
      c = await this.createCustomer(ev, paying);
      log.info("customer recorded", { customer: c.id, status: c.status, plan: c.plan });
      return;
    }

    const patch: Partial<Customer> = { lastEventAt: ev.timestamp, currentPeriodEnd: ev.currentPeriodEnd ?? c.currentPeriodEnd };
    if (c.status === "deleted" || c.status === "deprovisioning") {
      log.info("event for a deleted instance ignored", { customer: c.id });
      return;
    }

    if (revoked) {
      await this.revoke(c, patch);
      return;
    }

    if (paying) {
      if (c.status === "awaiting_payment") {
        c = await this.d.store.updateCustomer(c.id, { ...patch, status: c.plan === "unknown" ? "failed" : "pending" });
        if (c.status === "pending") await this.d.store.enqueue("provision", c.id, {}, this.now());
      } else if (c.status === "pending" && !(await this.d.store.hasOpenJob("provision", c.id))) {
        await this.d.store.enqueue("provision", c.id, {}, this.now());
      }
      if (ev.cancelAtPeriodEnd && c.status === "active") {
        c = await this.d.store.updateCustomer(c.id, { ...patch, status: "cancel_scheduled" });
        await this.d.store.enqueue("email", c.id, { template: "cancelScheduled" }, this.now());
        log.info("cancellation scheduled", { customer: c.id });
      } else if (!ev.cancelAtPeriodEnd && (c.status === "cancel_scheduled" || c.status === "pending_deletion")) {
        await this.d.store.cancelJobs(c.id, ["deprovision"]);
        c = await this.d.store.updateCustomer(c.id, { ...patch, status: "active", deleteAfter: undefined });
        log.info("cancellation undone, instance kept", { customer: c.id });
      } else {
        c = await this.d.store.updateCustomer(c.id, patch);
      }
      await this.applyProduct(c, ev);
      return;
    }
    // past_due, incomplete, unpaid: Polar retries the payment; a final failure arrives as subscription.revoked.
    await this.d.store.updateCustomer(c.id, patch);
  }

  private async createCustomer(ev: SubscriptionEvent, paying: boolean): Promise<Customer> {
    const plan = this.planFor(ev.productId);
    const now = this.now();
    const c: Customer = {
      id: randomUUID(),
      subscriptionId: ev.subscriptionId,
      polarCustomerId: ev.customerId,
      email: ev.email,
      name: ev.name,
      productId: ev.productId,
      plan,
      status: plan === "unknown" ? "failed" : paying ? "pending" : "awaiting_payment",
      slug: `om-${randomString(8, "abcdefghijkmnpqrstuvwxyz23456789")}`,
      railway: {},
      currentPeriodEnd: ev.currentPeriodEnd,
      lastEventAt: ev.timestamp,
      lastError: plan === "unknown" ? `Polar product ${ev.productId} is not in POLAR_PRODUCTS_FOUNDING or POLAR_PRODUCTS_GROWTH` : undefined,
      createdAt: now,
      updatedAt: now,
    };
    await this.d.store.insertCustomer(c);
    if (c.status === "pending") await this.d.store.enqueue("provision", c.id, {}, this.now());
    if (c.status === "failed") await this.alert(c, "unknown product, not provisioned");
    return c;
  }

  private async applyProduct(c: Customer, ev: SubscriptionEvent) {
    if (ev.productId === c.productId) return;
    const plan = this.planFor(ev.productId);
    if (plan === "unknown") {
      this.d.log.error("plan change to an unknown product ignored", { customer: c.id, productId: ev.productId });
      return;
    }
    await this.d.store.updateCustomer(c.id, { productId: ev.productId, plan });
    if (c.railway.appServiceId) await this.d.store.enqueue("plan_update", c.id, {}, this.now());
    this.d.log.info("plan changed", { customer: c.id, plan });
  }

  private async revoke(c: Customer, patch: Partial<Customer>) {
    const now = this.now();
    const hasResources = Boolean(c.railway.dbServiceId || c.railway.appServiceId || c.railway.dbVolumeId);
    await this.d.store.cancelJobs(c.id, ["provision", "await_health", "plan_update", "rotate_password"]);
    if (!hasResources) {
      await this.d.store.updateCustomer(c.id, { ...patch, status: "deleted", deletedAt: now });
      this.d.log.info("revoked before provisioning; nothing to delete", { customer: c.id });
      return;
    }
    if (c.status === "pending_deletion") {
      await this.d.store.updateCustomer(c.id, patch);
      return;
    }
    // Customers who never got their instance lose nothing: delete now. Others keep it for export during the grace period.
    const neverDelivered = !c.welcomeSentAt;
    const deleteAfter = neverDelivered ? now : new Date(now.getTime() + Math.min(this.cfg.graceDays, 30) * DAY);
    const next = await this.d.store.updateCustomer(c.id, { ...patch, status: "pending_deletion", deleteAfter });
    if (neverDelivered) await this.d.store.enqueue("deprovision", c.id, {}, this.now());
    else await this.d.store.enqueue("email", c.id, { template: "deletionScheduled" }, this.now());
    this.d.log.info("deletion scheduled", { customer: c.id, deleteAfter: next.deleteAfter?.toISOString() });
  }

  // ---------------------------------------------------------------- jobs

  async runJob(job: Job): Promise<void> {
    const c = await this.d.store.getCustomer(job.customerId);
    if (!c) return;
    switch (job.kind) {
      case "provision":
        return this.provision(c);
      case "await_health":
        return this.awaitHealth(c);
      case "deprovision":
        return this.deprovision(c, job.payload.force === true);
      case "plan_update":
        return this.planUpdate(c);
      case "rotate_password":
        return this.rotatePassword(c);
      case "email":
        return this.sendTemplate(c, String(job.payload.template));
    }
  }

  /** Every failed attempt of a job: the latest error is kept on the customer (shown in /admin). */
  async jobFailed(job: Job, error: string, final: boolean): Promise<void> {
    if (job.kind !== "provision") return;
    const c = await this.d.store.getCustomer(job.customerId);
    if (!c) return;
    await this.d.store.updateCustomer(c.id, { lastError: error });
    if (!final && job.attempts === MAX_JOB_ATTEMPTS) await this.alert({ ...c, lastError: error }, `${job.kind} still failing after ${job.attempts} attempts (retrying automatically)`);
  }

  /**
   * On boot (after a restart or a fix is deployed): open provision jobs run now instead of after
   * their backoff, and any customer whose provisioning stopped is picked up again.
   */
  async resumeOnBoot(): Promise<void> {
    const woken = await this.d.store.wakeJobs(["provision", "deprovision"], this.now());
    if (woken) this.d.log.info(`resuming ${woken} open job(s) after boot`);
    await this.resume();
  }

  /**
   * Customers who paid but have no instance and no job working on it get a new provision job.
   * Runs on boot and every sweep, so nobody needs the admin password to unstick a customer. A
   * customer that failed only its health check (deployed, with a domain) is left to /admin.
   */
  async resume(): Promise<number> {
    let n = 0;
    for (const c of await this.d.store.listCustomers()) {
      if (c.plan === "unknown") continue;
      const unfinished = !c.railway.appDeployed || !c.railway.domain;
      if (!(c.status === "pending" || c.status === "provisioning" || (c.status === "failed" && unfinished))) continue;
      if ((await this.d.store.hasOpenJob("provision", c.id)) || (await this.d.store.hasOpenJob("await_health", c.id))) continue;
      if (c.status === "provisioning" && !unfinished) {
        await this.d.store.updateCustomer(c.id, { provisionStartedAt: this.now() });
        await this.d.store.enqueue("await_health", c.id, {}, this.now());
      } else {
        if (c.status === "failed") await this.d.store.updateCustomer(c.id, { status: "pending", provisionStartedAt: undefined });
        await this.d.store.enqueue("provision", c.id, {}, this.now());
      }
      this.d.log.info(`resuming provisioning of ${c.slug}`, { customer: c.id, status: c.status, lastError: c.lastError });
      n++;
    }
    return n;
  }

  /** Called when a job gave up after MAX_JOB_ATTEMPTS. */
  async jobGaveUp(job: Job, error: string): Promise<void> {
    const c = await this.d.store.getCustomer(job.customerId);
    if (!c) return;
    const delivering = job.kind === "provision" || (job.kind === "await_health" && c.status === "provisioning");
    if (delivering || job.kind === "deprovision") {
      // A failed deletion goes back to pending_deletion (date already passed), so the hourly sweep tries again.
      const failed = await this.d.store.updateCustomer(c.id, delivering ? { status: "failed", lastError: error } : { status: "pending_deletion", deleteAfter: c.deleteAfter ?? this.now(), lastError: error });
      await this.alert(failed, `${job.kind} failed`);
    } else {
      await this.alert({ ...c, lastError: error }, `${job.kind} failed`);
    }
  }

  private dbName(c: Customer) {
    return `${c.slug}-db`;
  }

  private secretValue(length: number): string {
    // Railway's template function; checked after the write (ensureSecrets) and replaced if the API stored it literally.
    return this.cfg.railway.secretSource === "railway" ? `\${{secret(${length})}}` : randomString(length);
  }

  private async save(c: Customer, patch: Partial<Customer>): Promise<Customer> {
    return this.d.store.updateCustomer(c.id, patch);
  }

  async provision(c: Customer): Promise<void> {
    if (c.status !== "pending" && c.status !== "provisioning" && c.status !== "failed") {
      this.d.log.info("provision skipped", { customer: c.id, status: c.status });
      return;
    }
    if (c.plan === "unknown") throw new Error("unknown plan");
    const r = this.d.railway;
    const log = this.d.log.child({ customer: c.id, slug: c.slug });
    const region = this.cfg.railway.region;
    const regionConfig = { multiRegionConfig: { [region]: { numReplicas: 1 } } };
    c = await this.save(c, { status: "provisioning", provisionStartedAt: c.provisionStartedAt ?? this.now(), lastError: undefined });
    const refs = { ...c.railway };
    const persist = async () => {
      c = await this.save(c, { railway: { ...refs } });
    };

    // 0. Room in the project: Railway limits services per project, and a customer needs two.
    if (!refs.dbServiceId && !refs.appServiceId) {
      const used = await r.serviceCount();
      if (used + 2 > this.cfg.railway.maxServices) {
        throw new Error(
          `Railway project is full: ${used} of ${this.cfg.railway.maxServices} services used and a customer needs 2. Raise the plan's limit or move customers to a new project, then set RAILWAY_MAX_SERVICES.`,
        );
      }
    }
    // 1. Postgres: an empty service first, so nothing runs before the region and volume are set.
    if (!refs.dbServiceId) {
      const name = this.dbName(c);
      refs.dbServiceId = (await r.findServiceByName(name)) ?? (await r.createService(name, this.dbVariables()));
      await persist();
      log.info("database service created");
    }
    await r.updateInstance(refs.dbServiceId, regionConfig);
    if (!refs.dbVolumeId) {
      refs.dbVolumeId = await r.createVolume(refs.dbServiceId, PG_MOUNT, region);
      await persist();
      log.info("database volume created", { region });
    }
    if (!refs.dbDeployed) {
      await this.ensureSecrets(refs.dbServiceId, { POSTGRES_PASSWORD: 32 });
      await r.connectService(refs.dbServiceId, { image: this.cfg.railway.postgresImage });
      await r.deploy(refs.dbServiceId);
      refs.dbDeployed = true;
      await persist();
      log.info("database deploying");
    }

    // 2. The app, from the public repository (AGPL: Cloud runs the published source).
    if (!refs.appServiceId) {
      refs.appServiceId = (await r.findServiceByName(c.slug)) ?? (await r.createService(c.slug, this.appVariables(c)));
      await persist();
      log.info("app service created");
    }
    await r.updateInstance(refs.appServiceId, { ...regionConfig, healthcheckPath: "/api/health" });
    if (!refs.appDeployed) {
      const extra: Record<string, number> = { APP_SECRET: 48, ADMIN_PASSWORD: 24 };
      if (this.cfg.appBootstrap) extra.BOOTSTRAP_TOKEN = 43;
      await this.ensureSecrets(refs.appServiceId, extra);
      refs.secretsVerified = true;
      await r.connectService(refs.appServiceId, { repo: this.cfg.railway.repo, branch: this.cfg.railway.branch });
      await r.deploy(refs.appServiceId);
      refs.appDeployed = true;
      await persist();
      log.info("app deploying", { repo: this.cfg.railway.repo, branch: this.cfg.railway.branch });
    }

    // 3. Public URL.
    if (!refs.domain) {
      const existing = (await r.serviceDomains(refs.appServiceId))[0];
      const domain = existing ?? (await r.createDomain(refs.appServiceId, this.cfg.railway.appPort));
      refs.domainId = domain.id;
      refs.domain = domain.domain;
      await persist();
      c = await this.save(c, { url: `https://${domain.domain}` });
      log.info("domain ready", { domain: domain.domain });
    }
    await this.d.store.enqueue("await_health", c.id, {}, new Date(this.now().getTime() + HEALTH_POLL_MS));
  }

  private dbVariables(): Record<string, string> {
    // Same variables as Railway's Postgres template (checked on the existing openmargin Postgres service).
    return {
      PGDATA: `${PG_MOUNT}/pgdata`,
      POSTGRES_DB: "railway",
      POSTGRES_USER: "postgres",
      POSTGRES_PASSWORD: this.secretValue(32),
      PGDATABASE: "${{POSTGRES_DB}}",
      PGUSER: "${{POSTGRES_USER}}",
      PGPASSWORD: "${{POSTGRES_PASSWORD}}",
      PGHOST: "${{RAILWAY_PRIVATE_DOMAIN}}",
      PGPORT: "5432",
      DATABASE_URL: "postgresql://${{PGUSER}}:${{POSTGRES_PASSWORD}}@${{RAILWAY_PRIVATE_DOMAIN}}:5432/${{PGDATABASE}}",
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "60",
      SSL_CERT_DAYS: "820",
    };
  }

  appVariables(c: Customer): Record<string, string> {
    const plan = c.plan === "unknown" ? "founding" : c.plan;
    const vars: Record<string, string> = {
      ...this.cfg.planEnv[plan],
      NODE_ENV: "production",
      HOSTED: "true",
      TRUST_PROXY: "1",
      OPENMARGIN_PLAN: plan,
      DATABASE_URL: `\${{${this.dbName(c)}.DATABASE_URL}}`,
      APP_SECRET: this.secretValue(48),
      ADMIN_PASSWORD: this.secretValue(24),
      CRON_SECRET: instanceCronSecret(this.cfg.controlSecret, c.id),
    };
    if (this.cfg.appBootstrap) vars.BOOTSTRAP_TOKEN = this.secretValue(43);
    for (const k of Object.keys(this.cfg.planEnv[plan])) if (RESERVED_VARS.has(k)) throw new Error(`plan env may not set ${k}`);
    return vars;
  }

  /**
   * With SECRET_SOURCE=railway, checks that Railway rendered each ${{secret()}} into a real value.
   * Anything still literal or too short is replaced with a value from node:crypto. Values are never logged.
   */
  private async ensureSecrets(serviceId: string, lengths: Record<string, number>): Promise<void> {
    if (this.cfg.dryRun) return;
    let vars: Record<string, string>;
    try {
      vars = await this.d.railway.getVariables(serviceId);
    } catch (err) {
      // Rendering can fail (e.g. a ${{secret()}} Railway does not support outside templates): read the stored values instead.
      if (!(err instanceof RailwayError) || err.transient) throw err;
      this.d.log.warn("rendered variables unavailable, checking stored values", { serviceId, error: err });
      vars = await this.d.railway.getVariables(serviceId, { unrendered: true });
    }
    const replace: Record<string, string> = {};
    for (const [name, length] of Object.entries(lengths)) {
      const v = vars[name];
      if (!v || v.includes("${{") || v.length < Math.min(length, 24)) replace[name] = randomString(length);
    }
    if (Object.keys(replace).length) {
      this.d.log.warn("Railway did not render secret(); generated locally instead", { serviceId, names: Object.keys(replace) });
      await this.d.railway.upsertVariables(serviceId, replace, true);
    }
  }

  async awaitHealth(c: Customer): Promise<void> {
    if (c.status !== "provisioning" && !RUNNING.includes(c.status)) return;
    const ok = await this.checkHealth(c);
    if (ok) {
      if (c.status === "provisioning") c = await this.save(c, { status: "active" });
      if (!c.welcomeSentAt) await this.sendTemplate(c, "welcome");
      this.d.log.info("instance healthy", { customer: c.id });
      return;
    }
    const started = (c.provisionStartedAt ?? c.updatedAt).getTime();
    if (this.now().getTime() - started > this.cfg.healthTimeoutMs) {
      throw new Error(`instance not healthy after ${Math.round(this.cfg.healthTimeoutMs / 60_000)} minutes`);
    }
    throw new Reschedule(new Date(this.now().getTime() + HEALTH_POLL_MS));
  }

  async checkHealth(c: Customer): Promise<boolean> {
    if (!c.url) return false;
    let ok = this.cfg.dryRun;
    if (!this.cfg.dryRun) {
      try {
        ok = (await this.http(`${c.url}/api/health`)).status === 200;
      } catch {
        ok = false;
      }
    }
    await this.save(c, { lastHealthAt: this.now(), lastHealthOk: ok });
    return ok;
  }

  async deprovision(c: Customer, force = false): Promise<void> {
    if (c.status === "deleted") return;
    if (!force && c.status !== "pending_deletion" && c.status !== "deprovisioning") {
      this.d.log.warn("deprovision refused: customer is not pending deletion", { customer: c.id, status: c.status });
      return;
    }
    if (!force && c.deleteAfter && c.deleteAfter > this.now()) {
      throw new Reschedule(c.deleteAfter);
    }
    const r = this.d.railway;
    const refs = { ...c.railway };
    c = await this.save(c, { status: "deprovisioning" });
    const gone = async (what: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        if (err instanceof RailwayError && err.notFound) return;
        throw err;
      }
      this.d.log.info(`${what} deleted`, { customer: c.id });
    };
    // Only ids recorded for this customer are ever deleted.
    if (refs.appServiceId) {
      const id = refs.appServiceId;
      await gone("app service", () => r.deleteService(id));
      delete refs.appServiceId;
      c = await this.save(c, { railway: { ...refs } });
    }
    if (refs.dbServiceId) {
      const id = refs.dbServiceId;
      await gone("database service", () => r.deleteService(id));
      delete refs.dbServiceId;
      c = await this.save(c, { railway: { ...refs } });
    }
    if (refs.dbVolumeId) {
      const id = refs.dbVolumeId;
      await gone("database volume", () => r.deleteVolume(id));
      delete refs.dbVolumeId;
    }
    const delivered = Boolean(c.welcomeSentAt);
    c = await this.save(c, { railway: {}, status: "deleted", deletedAt: this.now(), setupTokenHash: undefined, name: undefined });
    await this.d.store.cancelJobs(c.id, ["await_health", "plan_update", "rotate_password", "provision"]);
    if (delivered) await this.sendTemplate(c, "deleted");
  }

  private async planUpdate(c: Customer) {
    if (!c.railway.appServiceId || c.plan === "unknown" || !RUNNING.includes(c.status)) return;
    await this.d.railway.upsertVariables(c.railway.appServiceId, { ...this.cfg.planEnv[c.plan], OPENMARGIN_PLAN: c.plan }, false);
  }

  /** New owner credentials and a new welcome email (owner action in /admin). */
  private async rotatePassword(c: Customer) {
    if (!c.railway.appServiceId || !RUNNING.includes(c.status)) return;
    const vars: Record<string, string> = { ADMIN_PASSWORD: randomString(24) };
    if (this.cfg.appBootstrap) vars.BOOTSTRAP_TOKEN = randomString(43);
    await this.d.railway.upsertVariables(c.railway.appServiceId, vars, false);
    await this.save(c, { welcomeSentAt: undefined, setupTokenHash: undefined, setupUsedAt: undefined, provisionStartedAt: this.now() });
    // The redeploy takes a minute; the welcome email goes out once the new deployment answers.
    await this.d.store.enqueue("await_health", c.id, {}, new Date(this.now().getTime() + 90_000));
  }

  async sendTemplate(c: Customer, template: string): Promise<void> {
    let mail: Mail | null;
    switch (template) {
      case "welcome": {
        const expires = new Date(this.now().getTime() + this.cfg.setupLinkTtlHours * 3_600_000);
        let link: string;
        if (this.cfg.appBootstrap && c.railway.appServiceId) {
          const token = this.cfg.dryRun ? "dry-run-token" : (await this.d.railway.getVariables(c.railway.appServiceId)).BOOTSTRAP_TOKEN;
          if (!token) throw new Error("BOOTSTRAP_TOKEN missing on the instance");
          link = `${c.url}/setup?token=${encodeURIComponent(token)}`;
          c = await this.save(c, { setupExpiresAt: expires });
        } else {
          const token = randomToken(32);
          c = await this.save(c, { setupTokenHash: sha256(token), setupExpiresAt: expires, setupUsedAt: undefined });
          link = `${this.cfg.publicUrl}/setup/${token}`;
        }
        mail = templates.welcome(this.cfg, c, link, this.cfg.appBootstrap);
        await this.d.mailer.send(mail);
        await this.save(c, { welcomeSentAt: this.now() });
        return;
      }
      case "cancelScheduled":
        mail = templates.cancelScheduled(this.cfg, c);
        break;
      case "deletionScheduled":
        mail = templates.deletionScheduled(this.cfg, c);
        break;
      case "deleted":
        mail = templates.deleted(this.cfg, c);
        break;
      default:
        throw new Error(`unknown email template ${template}`);
    }
    await this.d.mailer.send(mail);
  }

  private async alert(c: Customer, what: string) {
    this.d.log.error("owner alert", { customer: c.id, what, error: c.lastError });
    const mail = templates.ownerAlert(this.cfg, c, what);
    if (mail) await this.d.mailer.send(mail).catch((err) => this.d.log.error("owner alert email failed", { err }));
  }

  // ---------------------------------------------------------------- one-time setup link (fallback)

  /** Looks up a valid, unused, unexpired setup token. */
  async findSetup(token: string): Promise<Customer | undefined> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return undefined;
    const c = await this.d.store.bySetupTokenHash(sha256(token));
    if (!c || c.setupUsedAt || !c.setupExpiresAt || c.setupExpiresAt < this.now() || !RUNNING.includes(c.status)) return undefined;
    return c;
  }

  /** Reads the instance's ADMIN_PASSWORD from Railway and burns the token. Returns undefined if the token was already used. */
  async revealPassword(token: string): Promise<{ url: string; password: string; email: string } | undefined> {
    const c = await this.findSetup(token);
    if (!c?.railway.appServiceId || !c.url) return undefined;
    const password = (await this.d.railway.getVariables(c.railway.appServiceId)).ADMIN_PASSWORD;
    if (!password) throw new Error("ADMIN_PASSWORD missing on the instance");
    if (!(await this.d.store.burnSetupToken(c.id, sha256(token)))) return undefined;
    this.d.log.info("setup link used", { customer: c.id });
    return { url: c.url, password, email: c.email };
  }

  // ---------------------------------------------------------------- periodic sweep

  /**
   * Hourly: due deletions, health of running instances, and each instance's scheduled sync.
   * Customers are handled SWEEP_CONCURRENCY at a time, and the sync is started with ?async=1 (the
   * instance answers 202 at once and syncs in the background), so one slow instance cannot hold up
   * the rest and the sweep does not grow with the number of customers times the sync time.
   */
  async sweep(): Promise<void> {
    const now = this.now();
    await this.resume().catch((err) => this.d.log.error("resume failed", { err }));
    const customers = await this.d.store.listCustomers();
    let next = 0;
    const lane = async () => {
      while (next < customers.length) {
        const c = customers[next++];
        if (c) await this.sweepOne(c, now);
      }
    };
    await Promise.all(Array.from({ length: Math.min(SWEEP_CONCURRENCY, customers.length) }, lane));
  }

  private async sweepOne(c: Customer, now: Date): Promise<void> {
    try {
      if (c.status === "pending_deletion" && c.deleteAfter && c.deleteAfter <= now && !(await this.d.store.hasOpenJob("deprovision", c.id))) {
        await this.d.store.enqueue("deprovision", c.id, {}, this.now());
        return;
      }
      if (!RUNNING.includes(c.status)) return;
      const healthy = await this.checkHealth(c);
      if (healthy && this.cfg.runCron && !this.cfg.dryRun && c.status !== "pending_deletion" && c.url) {
        const res = await this.http(`${c.url}/api/cron/sync?async=1`, {
          method: "POST",
          headers: { authorization: `Bearer ${instanceCronSecret(this.cfg.controlSecret, c.id)}` },
        });
        // 202: started in the background. 200: an older instance that synced inline.
        if (res.status !== 202 && res.status !== 200) this.d.log.warn("instance sync was not accepted", { customer: c.id, status: res.status });
      }
    } catch (err) {
      this.d.log.error("sweep step failed", { customer: c.id, err });
    }
  }

  // ---------------------------------------------------------------- admin actions

  async adminRetry(id: string) {
    const c = await this.d.store.getCustomer(id);
    if (!c || c.plan === "unknown") return false;
    if (c.status === "failed" || c.status === "pending") {
      await this.d.store.updateCustomer(id, { status: "pending", lastError: undefined, provisionStartedAt: undefined });
      if (!(await this.d.store.hasOpenJob("provision", id))) await this.d.store.enqueue("provision", id, {}, this.now());
      return true;
    }
    if (c.status === "provisioning" && (await this.d.store.wakeJobs(["provision"], this.now(), id)) > 0) return true;
    if (c.status === "provisioning" && !(await this.d.store.hasOpenJob("provision", id)) && !(await this.d.store.hasOpenJob("await_health", id))) {
      await this.d.store.updateCustomer(id, { provisionStartedAt: this.now() });
      await this.d.store.enqueue("provision", id, {}, this.now());
      return true;
    }
    return false;
  }

  async adminDeprovision(id: string) {
    const c = await this.d.store.getCustomer(id);
    if (!c || c.status === "deleted") return false;
    await this.d.store.cancelJobs(id, ["provision", "await_health", "deprovision"]);
    await this.d.store.enqueue("deprovision", id, { force: true }, this.now());
    return true;
  }

  async adminNewSetupLink(id: string) {
    const c = await this.d.store.getCustomer(id);
    if (!c || !RUNNING.includes(c.status)) return false;
    await this.d.store.enqueue("rotate_password", id, {}, this.now());
    return true;
  }
}
