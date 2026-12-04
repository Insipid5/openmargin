import { readFileSync } from "node:fs";
import { loadConfig, type Config } from "../src/config.js";
import { Controller, type HttpGet } from "../src/controller.js";
import { createApp, type Request } from "../src/http.js";
import { memoryLogger } from "../src/log.js";
import { LogMailer } from "../src/mail.js";
import { RailwayClient, type Transport } from "../src/railway.js";
import { MemoryStore, type Store } from "../src/store.js";
import { sign, signingKeys } from "../src/webhook.js";
import { Worker } from "../src/worker.js";

// dist/test/helpers.js -> test/fixtures
const FIXTURES = new URL("../../test/fixtures/", import.meta.url);
export const fixture = (name: string): string => readFileSync(new URL(name, FIXTURES), "utf8");

export const WEBHOOK_SECRET = "whsec_" + Buffer.from("cloud-control-test-signing-key-32b").toString("base64");

export function testEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    POLAR_WEBHOOK_SECRET: WEBHOOK_SECRET,
    POLAR_PRODUCTS_FOUNDING: "prod-founding-monthly,prod-founding-yearly",
    POLAR_PRODUCTS_GROWTH: "prod-growth-monthly,prod-growth-yearly",
    RAILWAY_PROJECT_TOKEN: "project-token-that-must-never-be-logged",
    CONTROL_DATABASE_URL: "postgres://unused",
    PUBLIC_URL: "https://control.example.com",
    SMTP_URL: "smtp://unused",
    MAIL_FROM: "OpenMargin Cloud <cloud@test.invalid>",
    CONTROL_ADMIN_PASSWORD: "admin-password-for-tests",
    CONTROL_SECRET: "control-secret-for-tests-0123456789abcdef",
    SECRET_SOURCE: "railway",
    ...overrides,
  };
}

export function signedRequest(body: string, opts: { id?: string; secret?: string; timestamp?: number } = {}): Request {
  const id = opts.id ?? `msg_${Math.random().toString(36).slice(2)}`;
  const ts = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const key = signingKeys(opts.secret ?? WEBHOOK_SECRET)[0] as Buffer;
  return {
    method: "POST",
    path: "/webhooks/polar",
    headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sign(key, id, ts, body)}`, "content-type": "application/json" },
    body: Buffer.from(body),
    ip: "203.0.113.7",
  };
}

/**
 * A fake Railway GraphQL endpoint: answers by operation name, keeps services/volumes/variables
 * in memory, renders ${{secret(n)}} like Railway does, and records every call.
 */
export class FakeRailway {
  calls: { op: string; variables: Record<string, unknown>; headers: Record<string, string> }[] = [];
  services = new Map<string, { name: string; variables: Record<string, string>; source?: unknown; branch?: string }>();
  triggers = new Map<string, { id: string; branch: string; repository: string }>();
  /** Like production: a project token (Project-Access-Token) is refused for serviceConnect, which is not environment-scoped. */
  projectTokenRefusesServiceConnect = true;
  /** When true, the rendered variables query fails (only unrendered works). */
  renderFails = false;
  volumes = new Map<string, string>();
  domains = new Map<string, { id: string; domain: string }>();
  failNext = new Map<string, number>();
  /** When false, ${{secret()}} is stored literally (to test the local fallback). */
  rendersSecrets = true;
  private n = 0;

  transport: Transport = async (body, headers) => {
    const { operationName: op, variables } = JSON.parse(body) as { operationName: string; variables: Record<string, unknown> };
    this.calls.push({ op, variables, headers });
    const fails = this.failNext.get(op) ?? 0;
    if (fails > 0) {
      this.failNext.set(op, fails - 1);
      return { status: 429, headers: new Headers({ "retry-after": "0" }), text: "" };
    }
    const data = op === "serviceConnect" && headers["project-access-token"] && this.projectTokenRefusesServiceConnect ? new Error("Not Authorized") : this.answer(op, variables);
    if (data instanceof Error) return { status: 200, headers: new Headers(), text: JSON.stringify({ data: null, errors: [{ message: data.message, extensions: { code: "INTERNAL_SERVER_ERROR", traceId: "1" } }] }) };
    return { status: 200, headers: new Headers(), text: JSON.stringify({ data }) };
  };

  private render(v: string): string {
    return this.rendersSecrets ? v.replace(/\$\{\{secret\((\d+)\)\}\}/g, (_m, n: string) => "S".repeat(Number(n))) : v;
  }

  private answer(op: string, v: Record<string, unknown>): unknown {
    const input = (v.input ?? {}) as Record<string, unknown>;
    switch (op) {
      case "projectToken":
        return { projectToken: { projectId: "proj-1", environmentId: "env-1" } };
      case "projectServices":
        return { project: { services: { edges: [...this.services].map(([id, s]) => ({ node: { id, name: s.name } })) } } };
      case "serviceCreate": {
        const id = `svc-${++this.n}`;
        const vars: Record<string, string> = {};
        for (const [k, val] of Object.entries((input.variables ?? {}) as Record<string, string>)) vars[k] = this.render(val);
        this.services.set(id, { name: String(input.name), variables: vars });
        return { serviceCreate: { id } };
      }
      case "serviceInstanceUpdate": {
        if (input.source) {
          const s = this.services.get(String(v.serviceId));
          if (!s) return new Error("Service not found");
          s.source = input.source;
        }
        return { serviceInstanceUpdate: true };
      }
      case "deploymentTriggers": {
        const t = this.triggers.get(String(v.serviceId));
        return { deploymentTriggers: { edges: t ? [{ node: t }] : [] } };
      }
      case "deploymentTriggerCreate": {
        const t = { id: `trg-${++this.n}`, branch: String(input.branch), repository: String(input.repository) };
        this.triggers.set(String(input.serviceId), t);
        const s = this.services.get(String(input.serviceId));
        if (s) s.branch = t.branch;
        return { deploymentTriggerCreate: { id: t.id } };
      }
      case "serviceConnect": {
        const s = this.services.get(String(v.id));
        if (!s) return new Error("Service not found");
        s.source = input;
        return { serviceConnect: { id: v.id } };
      }
      case "volumeCreate": {
        const id = `vol-${++this.n}`;
        this.volumes.set(id, String(input.serviceId));
        return { volumeCreate: { id } };
      }
      case "serviceInstanceDeployV2":
        return { serviceInstanceDeployV2: "deploy-1" };
      case "domains":
        return { domains: { serviceDomains: [...this.domains].filter(([sid]) => sid === v.serviceId).map(([, d]) => d) } };
      case "serviceDomainCreate": {
        const d = { id: `dom-${++this.n}`, domain: `${this.services.get(String(input.serviceId))?.name}-production.up.railway.app` };
        this.domains.set(String(input.serviceId), d);
        return { serviceDomainCreate: d };
      }
      case "variableCollectionUpsert": {
        const s = this.services.get(String(input.serviceId));
        if (!s) return new Error("Service not found");
        Object.assign(s.variables, input.variables as Record<string, string>);
        return { variableCollectionUpsert: true };
      }
      case "variables": {
        if (this.renderFails && !v.unrendered) return new Error("Failed to render variables");
        const s = this.services.get(String(v.serviceId));
        return s ? { variables: s.variables } : new Error("Service not found");
      }
      case "serviceDelete":
        if (!this.services.delete(String(v.id))) return new Error("Service not found");
        return { serviceDelete: true };
      case "volumeDelete":
        if (!this.volumes.delete(String(v.volumeId))) return new Error("Volume not found");
        return { volumeDelete: true };
      default:
        return new Error(`unexpected operation ${op}`);
    }
  }
  ops() {
    return this.calls.map((c) => c.op);
  }
}

export function harness(envOverrides: Record<string, string> = {}, storeOverride?: Store) {
  const cfg: Config = loadConfig(testEnv(envOverrides));
  const log = memoryLogger();
  const store = storeOverride ?? new MemoryStore();
  const fake = new FakeRailway();
  const railway = new RailwayClient({ projectToken: cfg.railway.projectToken, transport: fake.transport, log, sleep: async () => {} });
  const mailer = new LogMailer();
  let clock = new Date("2026-12-03T10:00:00Z");
  const now = () => clock;
  const healthy = { value: true };
  const httpCalls: { url: string; method: string; headers?: Record<string, string> }[] = [];
  const http: HttpGet = async (url, init) => {
    httpCalls.push({ url, method: init?.method ?? "GET", headers: init?.headers });
    return { status: healthy.value ? 200 : 503 };
  };
  const controller = new Controller({ cfg, store, railway, mailer, log, http, now });
  const app = createApp({ cfg, store, controller, log });
  const worker = new Worker(store, controller, log, now);
  /** Runs due jobs until the queue is idle (at the current fake time). */
  const drain = async () => {
    for (let i = 0; i < 50; i++) if ((await worker.tick()) === 0) return;
    throw new Error("queue did not drain");
  };
  const advance = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  const send = (name: string, id?: string) => app(signedRequest(fixture(name), { id }));
  return { cfg, log, store, fake, railway, mailer, controller, app, worker, drain, advance, now, healthy, httpCalls, send };
}
