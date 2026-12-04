/**
 * Cloud control's own state: customers, processed webhook ids and a job queue.
 * PgStore keeps it in Postgres (its own schema); MemoryStore is for tests and DRY_RUN.
 */
import postgres from "postgres";
import type { Plan } from "./config.js";

export type CustomerStatus =
  | "awaiting_payment" // subscription created, first payment not through yet
  | "pending" // paid, waiting for the provision job
  | "provisioning"
  | "active"
  | "cancel_scheduled" // canceled at period end, still paid and running
  | "pending_deletion" // revoked; running for data export until deleteAfter
  | "deprovisioning"
  | "deleted"
  | "failed"; // provisioning gave up; owner retries from /admin

export interface RailwayRefs {
  dbServiceId?: string;
  dbVolumeId?: string;
  dbDeployed?: boolean;
  appServiceId?: string;
  appDeployed?: boolean;
  domainId?: string;
  domain?: string;
  secretsVerified?: boolean;
}

export interface Customer {
  id: string;
  subscriptionId: string;
  polarCustomerId: string;
  email: string;
  name?: string;
  productId: string;
  plan: Plan | "unknown";
  status: CustomerStatus;
  slug: string;
  railway: RailwayRefs;
  url?: string;
  setupTokenHash?: string;
  setupExpiresAt?: Date;
  setupUsedAt?: Date;
  welcomeSentAt?: Date;
  provisionStartedAt?: Date;
  currentPeriodEnd?: Date;
  deleteAfter?: Date;
  deletedAt?: Date;
  lastEventAt?: Date;
  lastHealthAt?: Date;
  lastHealthOk?: boolean;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type JobKind = "provision" | "await_health" | "deprovision" | "plan_update" | "email" | "rotate_password";

export interface Job {
  id: number;
  kind: JobKind;
  customerId: string;
  payload: Record<string, unknown>;
  runAt: Date;
  attempts: number;
  lastError?: string;
}

/** Read-only job queue numbers for GET /status.json. */
export interface JobStats {
  open: number;
  /** Open jobs that failed at least once and wait for a retry (newest first, at most 20). */
  retrying: { id: number; kind: JobKind; customerId: string; attempts: number; lastError: string }[];
}

export interface Store {
  init(): Promise<void>;
  /**
   * Claims a webhook id. False when it was already PROCESSED, or is being processed right now (claimed
   * less than 5 minutes ago). A claim that never got processed (the process crashed in between) can be
   * claimed again by Polar's retry, so a crash between "recorded" and "handled" does not lose the event.
   */
  recordEvent(id: string, type: string): Promise<boolean>;
  /** Marks a claimed webhook as handled. */
  markEventProcessed(id: string): Promise<void>;
  forgetEvent(id: string): Promise<void>;
  getCustomer(id: string): Promise<Customer | undefined>;
  bySubscription(subscriptionId: string): Promise<Customer | undefined>;
  byPolarCustomer(polarCustomerId: string): Promise<Customer[]>;
  bySetupTokenHash(hash: string): Promise<Customer | undefined>;
  /** Atomically clears an unused setup token. Returns false if someone else used it first. */
  burnSetupToken(customerId: string, hash: string): Promise<boolean>;
  listCustomers(): Promise<Customer[]>;
  insertCustomer(c: Customer): Promise<void>;
  updateCustomer(id: string, patch: Partial<Customer>): Promise<Customer>;
  enqueue(kind: JobKind, customerId: string, payload?: Record<string, unknown>, runAt?: Date): Promise<void>;
  /** True if an unfinished job of this kind exists for the customer. */
  hasOpenJob(kind: JobKind, customerId: string): Promise<boolean>;
  /** Claims up to `limit` due jobs, locking each for `lockMs`. */
  claimJobs(limit: number, lockMs: number, now?: Date): Promise<Job[]>;
  completeJob(id: number): Promise<void>;
  failJob(id: number, error: string, retryAt: Date | null): Promise<void>;
  /** Runs the job again later without counting this run as an attempt. */
  rescheduleJob(id: number, at: Date): Promise<void>;
  cancelJobs(customerId: string, kinds: JobKind[]): Promise<void>;
  /**
   * Makes open jobs of these kinds due at `at` and drops their locks (boot after a restart or
   * redeploy, admin retry). Only one cloud-control replica runs, so no live worker holds a lock then.
   */
  wakeJobs(kinds: JobKind[], at: Date, customerId?: string): Promise<number>;
  jobStats(): Promise<JobStats>;
  close(): Promise<void>;
}

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  private events = new Map<string, { at: number; done: boolean }>();
  private customers = new Map<string, Customer>();
  private jobs: (Job & { done: boolean; lockedUntil?: Date })[] = [];
  private nextJob = 1;
  async init() {}
  async recordEvent(id: string) {
    const e = this.events.get(id);
    if (e && (e.done || Date.now() - e.at < 5 * 60_000)) return false;
    this.events.set(id, { at: Date.now(), done: false });
    return true;
  }
  async markEventProcessed(id: string) {
    const e = this.events.get(id);
    if (e) e.done = true;
  }
  /** Test hook: makes a claim look older than it is (a crash a while ago). */
  ageEvent(id: string, ms: number) {
    const e = this.events.get(id);
    if (e) e.at -= ms;
  }
  async forgetEvent(id: string) {
    this.events.delete(id);
  }
  async getCustomer(id: string) {
    const c = this.customers.get(id);
    return c && clone(c);
  }
  async bySubscription(subscriptionId: string) {
    return this.find((c) => c.subscriptionId === subscriptionId)[0];
  }
  async byPolarCustomer(polarCustomerId: string) {
    return this.find((c) => c.polarCustomerId === polarCustomerId);
  }
  async bySetupTokenHash(hash: string) {
    return this.find((c) => c.setupTokenHash === hash)[0];
  }
  async burnSetupToken(customerId: string, hash: string) {
    const c = this.customers.get(customerId);
    if (!c || c.setupTokenHash !== hash || c.setupUsedAt) return false;
    c.setupTokenHash = undefined;
    c.setupUsedAt = new Date();
    return true;
  }
  async listCustomers() {
    return this.find(() => true).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  private find(p: (c: Customer) => boolean) {
    return [...this.customers.values()].filter(p).map(clone);
  }
  async insertCustomer(c: Customer) {
    if (this.find((x) => x.subscriptionId === c.subscriptionId).length) throw new Error("duplicate subscription");
    this.customers.set(c.id, clone(c));
  }
  async updateCustomer(id: string, patch: Partial<Customer>) {
    const c = this.customers.get(id);
    if (!c) throw new Error(`customer ${id} not found`);
    const next = { ...c, ...clone(patch), updatedAt: new Date() };
    this.customers.set(id, next);
    return clone(next);
  }
  async enqueue(kind: JobKind, customerId: string, payload: Record<string, unknown> = {}, runAt = new Date()) {
    this.jobs.push({ id: this.nextJob++, kind, customerId, payload, runAt, attempts: 0, done: false });
  }
  async hasOpenJob(kind: JobKind, customerId: string) {
    return this.jobs.some((j) => !j.done && j.kind === kind && j.customerId === customerId);
  }
  async claimJobs(limit: number, lockMs: number, now = new Date()) {
    const due = this.jobs.filter((j) => !j.done && j.runAt <= now && (!j.lockedUntil || j.lockedUntil <= now)).slice(0, limit);
    for (const j of due) {
      j.lockedUntil = new Date(now.getTime() + lockMs);
      j.attempts++;
    }
    return due.map((j): Job => clone({ id: j.id, kind: j.kind, customerId: j.customerId, payload: j.payload, runAt: j.runAt, attempts: j.attempts, lastError: j.lastError }));
  }
  async completeJob(id: number) {
    const j = this.jobs.find((x) => x.id === id);
    if (j) j.done = true;
  }
  async failJob(id: number, error: string, retryAt: Date | null) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    j.lastError = error;
    j.lockedUntil = undefined;
    if (retryAt) j.runAt = retryAt;
    else j.done = true;
  }
  async rescheduleJob(id: number, at: Date) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    j.attempts = Math.max(0, j.attempts - 1);
    j.lockedUntil = undefined;
    j.runAt = at;
  }
  async cancelJobs(customerId: string, kinds: JobKind[]) {
    for (const j of this.jobs) if (j.customerId === customerId && kinds.includes(j.kind)) j.done = true;
  }
  async wakeJobs(kinds: JobKind[], at: Date, customerId?: string) {
    let n = 0;
    for (const j of this.jobs) {
      if (j.done || !kinds.includes(j.kind) || (customerId && j.customerId !== customerId)) continue;
      j.lockedUntil = undefined;
      if (j.runAt > at) j.runAt = at;
      n++;
    }
    return n;
  }
  async jobStats(): Promise<JobStats> {
    const open = this.jobs.filter((j) => !j.done);
    const retrying = open
      .filter((j) => j.lastError)
      .sort((a, b) => b.id - a.id)
      .slice(0, 20)
      .map((j) => ({ id: j.id, kind: j.kind, customerId: j.customerId, attempts: j.attempts, lastError: j.lastError as string }));
    return { open: open.length, retrying };
  }
  /** Test helper. */
  openJobs() {
    return this.jobs.filter((j) => !j.done).map(clone);
  }
  async close() {}
}

type Row = Record<string, unknown>;

const COLUMNS: [keyof Customer, string][] = [
  ["id", "id"],
  ["subscriptionId", "subscription_id"],
  ["polarCustomerId", "polar_customer_id"],
  ["email", "email"],
  ["name", "name"],
  ["productId", "product_id"],
  ["plan", "plan"],
  ["status", "status"],
  ["slug", "slug"],
  ["railway", "railway"],
  ["url", "url"],
  ["setupTokenHash", "setup_token_hash"],
  ["setupExpiresAt", "setup_expires_at"],
  ["setupUsedAt", "setup_used_at"],
  ["welcomeSentAt", "welcome_sent_at"],
  ["provisionStartedAt", "provision_started_at"],
  ["currentPeriodEnd", "current_period_end"],
  ["deleteAfter", "delete_after"],
  ["deletedAt", "deleted_at"],
  ["lastEventAt", "last_event_at"],
  ["lastHealthAt", "last_health_at"],
  ["lastHealthOk", "last_health_ok"],
  ["lastError", "last_error"],
  ["createdAt", "created_at"],
  ["updatedAt", "updated_at"],
];

function fromRow(r: Row): Customer {
  const c: Record<string, unknown> = {};
  for (const [key, col] of COLUMNS) if (r[col] !== null && r[col] !== undefined) c[key] = r[col];
  c.railway = (r.railway as RailwayRefs | null) ?? {};
  return c as unknown as Customer;
}

export class PgStore implements Store {
  private readonly sql: postgres.Sql;
  constructor(
    url: string,
    private readonly schema: string,
  ) {
    this.sql = postgres(url, { max: 5, onnotice: () => {}, connection: { search_path: schema } });
  }

  async init() {
    const s = this.sql;
    await s.unsafe(`create schema if not exists ${this.schema}`);
    await s.unsafe(`
      create table if not exists ${this.schema}.events (
        id text primary key, type text not null, received_at timestamptz not null default now(), processed_at timestamptz);
      alter table ${this.schema}.events add column if not exists processed_at timestamptz;
      create table if not exists ${this.schema}.customers (
        id text primary key,
        subscription_id text not null unique,
        polar_customer_id text not null,
        email text not null,
        name text,
        product_id text not null,
        plan text not null,
        status text not null,
        slug text not null unique,
        railway jsonb not null default '{}',
        url text,
        setup_token_hash text unique,
        setup_expires_at timestamptz,
        setup_used_at timestamptz,
        welcome_sent_at timestamptz,
        provision_started_at timestamptz,
        current_period_end timestamptz,
        delete_after timestamptz,
        deleted_at timestamptz,
        last_event_at timestamptz,
        last_health_at timestamptz,
        last_health_ok boolean,
        last_error text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now());
      create index if not exists customers_polar_customer on ${this.schema}.customers (polar_customer_id);
      create table if not exists ${this.schema}.jobs (
        id bigserial primary key,
        kind text not null,
        customer_id text not null references ${this.schema}.customers(id),
        payload jsonb not null default '{}',
        run_at timestamptz not null default now(),
        locked_until timestamptz,
        attempts int not null default 0,
        last_error text,
        done_at timestamptz);
      create index if not exists jobs_due on ${this.schema}.jobs (run_at) where done_at is null;`);
  }

  async recordEvent(id: string, type: string) {
    const rows = await this.sql`
      insert into events (id, type) values (${id}, ${type})
      on conflict (id) do update set received_at = now()
        where events.processed_at is null and events.received_at < now() - interval '5 minutes'
      returning id`;
    return rows.length === 1;
  }
  async markEventProcessed(id: string) {
    await this.sql`update events set processed_at = now() where id = ${id}`;
  }
  async forgetEvent(id: string) {
    await this.sql`delete from events where id = ${id}`;
  }
  async getCustomer(id: string) {
    const [r] = await this.sql`select * from customers where id = ${id}`;
    return r && fromRow(r);
  }
  async bySubscription(subscriptionId: string) {
    const [r] = await this.sql`select * from customers where subscription_id = ${subscriptionId}`;
    return r && fromRow(r);
  }
  async byPolarCustomer(polarCustomerId: string) {
    return (await this.sql`select * from customers where polar_customer_id = ${polarCustomerId}`).map(fromRow);
  }
  async bySetupTokenHash(hash: string) {
    const [r] = await this.sql`select * from customers where setup_token_hash = ${hash}`;
    return r && fromRow(r);
  }
  async burnSetupToken(customerId: string, hash: string) {
    const rows = await this.sql`update customers set setup_token_hash = null, setup_used_at = now(), updated_at = now()
      where id = ${customerId} and setup_token_hash = ${hash} and setup_used_at is null returning id`;
    return rows.length === 1;
  }
  async listCustomers() {
    return (await this.sql`select * from customers order by created_at desc`).map(fromRow);
  }
  private toRow(c: Partial<Customer>): Row {
    const row: Row = {};
    for (const [key, col] of COLUMNS) if (key in c) row[col] = key === "railway" ? this.sql.json(c.railway as postgres.JSONValue) : (c[key] ?? null);
    return row;
  }
  async insertCustomer(c: Customer) {
    const row = this.toRow(c);
    await this.sql`insert into customers ${this.sql(row)}`;
  }
  async updateCustomer(id: string, patch: Partial<Customer>) {
    const row = this.toRow({ ...patch, updatedAt: new Date() });
    delete row.id;
    const [r] = await this.sql`update customers set ${this.sql(row)} where id = ${id} returning *`;
    if (!r) throw new Error(`customer ${id} not found`);
    return fromRow(r);
  }
  async enqueue(kind: JobKind, customerId: string, payload: Record<string, unknown> = {}, runAt = new Date()) {
    await this.sql`insert into jobs (kind, customer_id, payload, run_at) values (${kind}, ${customerId}, ${this.sql.json(payload as postgres.JSONValue)}, ${runAt})`;
  }
  async hasOpenJob(kind: JobKind, customerId: string) {
    const rows = await this.sql`select 1 from jobs where kind = ${kind} and customer_id = ${customerId} and done_at is null limit 1`;
    return rows.length > 0;
  }
  async claimJobs(limit: number, lockMs: number, now = new Date()) {
    const until = new Date(now.getTime() + lockMs);
    const rows = await this.sql`
      update jobs set locked_until = ${until}, attempts = attempts + 1
      where id in (
        select id from jobs
        where done_at is null and run_at <= ${now} and (locked_until is null or locked_until <= ${now})
        order by run_at limit ${limit} for update skip locked)
      returning *`;
    return rows.map((r) => ({
      id: Number(r.id),
      kind: r.kind as JobKind,
      customerId: r.customer_id as string,
      payload: (r.payload ?? {}) as Record<string, unknown>,
      runAt: r.run_at as Date,
      attempts: r.attempts as number,
      lastError: (r.last_error as string | null) ?? undefined,
    }));
  }
  async completeJob(id: number) {
    await this.sql`update jobs set done_at = now(), locked_until = null where id = ${id}`;
  }
  async failJob(id: number, error: string, retryAt: Date | null) {
    if (retryAt) await this.sql`update jobs set last_error = ${error}, locked_until = null, run_at = ${retryAt} where id = ${id}`;
    else await this.sql`update jobs set last_error = ${error}, locked_until = null, done_at = now() where id = ${id}`;
  }
  async rescheduleJob(id: number, at: Date) {
    await this.sql`update jobs set attempts = greatest(attempts - 1, 0), locked_until = null, run_at = ${at} where id = ${id}`;
  }
  async jobStats(): Promise<JobStats> {
    const [c] = await this.sql`select count(*)::int as n from jobs where done_at is null`;
    const rows = await this.sql`
      select id, kind, customer_id, attempts, last_error from jobs
      where done_at is null and last_error is not null order by id desc limit 20`;
    return {
      open: Number(c?.n ?? 0),
      retrying: rows.map((r) => ({ id: Number(r.id), kind: r.kind as JobKind, customerId: String(r.customer_id), attempts: Number(r.attempts), lastError: String(r.last_error) })),
    };
  }
  async cancelJobs(customerId: string, kinds: JobKind[]) {
    await this.sql`update jobs set done_at = now() where customer_id = ${customerId} and done_at is null and kind in ${this.sql(kinds)}`;
  }
  async wakeJobs(kinds: JobKind[], at: Date, customerId?: string) {
    const rows = customerId
      ? await this.sql`update jobs set locked_until = null, run_at = least(run_at, ${at}) where done_at is null and kind in ${this.sql(kinds)} and customer_id = ${customerId} returning id`
      : await this.sql`update jobs set locked_until = null, run_at = least(run_at, ${at}) where done_at is null and kind in ${this.sql(kinds)} returning id`;
    return rows.length;
  }
  async close() {
    await this.sql.end({ timeout: 5 });
  }
}
