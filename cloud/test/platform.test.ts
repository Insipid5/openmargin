import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError, loadConfig } from "../src/config.js";
import { Controller } from "../src/controller.js";
import { createApp, forwardedClient } from "../src/http.js";
import { memoryLogger, redact, scrub } from "../src/log.js";
import { LogMailer } from "../src/mail.js";
import { DryRunRailway, RailwayClient, RailwayError, type Transport } from "../src/railway.js";
import { MemoryStore } from "../src/store.js";
import { FOREVER_CAP_MS, Worker, backoffMs } from "../src/worker.js";
import { fixture, harness, signedRequest, testEnv } from "./helpers.js";

test("config: grace period is capped at 30 days, products are required, secrets have minimum lengths", () => {
  assert.equal(loadConfig(testEnv()).graceDays, 14);
  assert.throws(() => loadConfig(testEnv({ DELETION_GRACE_DAYS: "31" })), ConfigError);
  assert.throws(() => loadConfig(testEnv({ DELETION_GRACE_DAYS: "0" })), ConfigError);
  assert.throws(() => loadConfig(testEnv({ POLAR_PRODUCTS_FOUNDING: "", POLAR_PRODUCTS_GROWTH: "" })), /POLAR_PRODUCTS/);
  assert.throws(() => loadConfig(testEnv({ CONTROL_SECRET: "short" })), /CONTROL_SECRET/);
  assert.throws(() => loadConfig(testEnv({ PLAN_ENV_GROWTH: '{"HOSTED":"false"}' })), /may not set HOSTED/);
  assert.throws(() => loadConfig(testEnv({ RAILWAY_PROJECT_TOKEN: "" })), /RAILWAY_PROJECT_TOKEN/);
  const c = loadConfig(testEnv({ PLAN_ENV_GROWTH: '{"OPENMARGIN_MAX_STORES":"3"}' }));
  assert.equal(c.products.get("prod-growth-yearly"), "growth");
  assert.deepEqual(c.planEnv.growth, { OPENMARGIN_MAX_STORES: "3" });
  assert.equal(c.railway.region, "europe-west4-drams3a");
});

test("config errors name variables, never their values", () => {
  try {
    loadConfig(testEnv({ CONTROL_SECRET: "tiny-secret-value" }));
    assert.fail("should throw");
  } catch (err) {
    assert.ok(!(err as Error).message.includes("tiny-secret-value"));
  }
});

test("logs redact secret-looking fields and credentials inside text", () => {
  const out = redact({ ok: 1, APP_SECRET: "x", nested: { authorization: "Bearer abc", list: [{ password: "p" }] }, msg: "postgres://u:pw@host/db" }) as Record<string, unknown>;
  assert.equal(out.APP_SECRET, "[redacted]");
  assert.deepEqual(out.nested, { authorization: "[redacted]", list: [{ password: "[redacted]" }] });
  assert.equal(out.msg, "postgres://[redacted]@host/db");
  assert.equal(scrub("Bearer abc.def and whsec_abcd"), "Bearer [redacted] and whsec_[redacted]");
});

test("Railway client: retries 429 honouring Retry-After, does not retry a mutation after a 500, surfaces GraphQL errors", async () => {
  const log = memoryLogger();
  const sleeps: number[] = [];
  let n = 0;
  const t429: Transport = async () => {
    n++;
    if (n < 3) return { status: 429, headers: new Headers({ "retry-after": "2" }), text: "" };
    return { status: 200, headers: new Headers(), text: JSON.stringify({ data: { serviceCreate: { id: "svc" } } }) };
  };
  const c1 = new RailwayClient({ apiToken: "tok", projectId: "p", environmentId: "e", transport: t429, log, sleep: async (ms) => void sleeps.push(ms) });
  assert.equal(await c1.createService("x", {}), "svc");
  assert.deepEqual(sleeps, [2000, 2000]);

  let calls = 0;
  const t500: Transport = async () => {
    calls++;
    return { status: 500, headers: new Headers(), text: "{}" };
  };
  const c2 = new RailwayClient({ apiToken: "tok", projectId: "p", environmentId: "e", transport: t500, log, sleep: async () => {} });
  await assert.rejects(c2.createService("x", {}), RailwayError);
  assert.equal(calls, 1, "a mutation that got a response is not repeated");
  calls = 0;
  await assert.rejects(c2.getVariables("svc"), RailwayError);
  assert.equal(calls, 5, "queries are retried");

  const tErr: Transport = async () => ({ status: 200, headers: new Headers(), text: JSON.stringify({ data: null, errors: [{ message: "Not Authorized", extensions: { code: "INTERNAL_SERVER_ERROR", traceId: "42" } }] }) });
  const c3 = new RailwayClient({ apiToken: "tok", projectId: "p", environmentId: "e", transport: tErr, log, sleep: async () => {} });
  await assert.rejects(c3.deleteService("svc"), (err: RailwayError) => err.traceId === "42" && /Not Authorized/.test(err.message));

  let seen: Record<string, string> = {};
  const tHdr: Transport = async (_b, h) => {
    seen = h;
    return { status: 200, headers: new Headers(), text: JSON.stringify({ data: { serviceDelete: true } }) };
  };
  await new RailwayClient({ apiToken: "workspace-tok", projectId: "p", environmentId: "e", transport: tHdr, log }).deleteService("s");
  assert.equal(seen.authorization, "Bearer workspace-tok");
  assert.ok(!JSON.stringify(log.lines).includes("tok"), "tokens never logged");
});

test("job backoff grows exponentially and is capped at one hour (15 minutes for jobs that never give up)", () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => backoffMs(n)), [30_000, 60_000, 120_000, 240_000]);
  assert.equal(backoffMs(20), 3_600_000);
  assert.equal(backoffMs(500, FOREVER_CAP_MS), 15 * 60_000);
});

test("DRY_RUN: whole flow runs without Railway, logs the plan with variable names only", async () => {
  const env = testEnv({ DRY_RUN: "true" });
  delete env.RAILWAY_PROJECT_TOKEN;
  delete env.CONTROL_DATABASE_URL;
  delete env.SMTP_URL;
  const cfg = loadConfig(env);
  const log = memoryLogger();
  const store = new MemoryStore();
  const railway = new DryRunRailway(log);
  const mailer = new LogMailer(log);
  const controller = new Controller({ cfg, store, railway, mailer, log });
  const app = createApp({ cfg, store, controller, log });
  assert.equal((await app(signedRequest(fixture("subscription.active.json")))).status, 202);
  const worker = new Worker(store, controller, log);
  await worker.tick();
  // The health job runs 30 s later; run it directly.
  const [c] = await store.listCustomers();
  assert.ok(c);
  await controller.awaitHealth(c);

  assert.deepEqual(
    railway.calls.map((x) => x.op),
    ["serviceCreate", "serviceInstanceUpdate", "volumeCreate", "serviceInstanceUpdate", "serviceInstanceDeployV2", "serviceCreate", "serviceInstanceUpdate", "serviceInstanceUpdate", "deploymentTriggerCreate", "serviceInstanceDeployV2", "serviceDomainCreate"],
  );
  const appCreate = railway.calls[5]?.args;
  assert.deepEqual(appCreate?.variableNames, ["ADMIN_PASSWORD", "APP_SECRET", "CRON_SECRET", "DATABASE_URL", "HOSTED", "NODE_ENV", "OPENMARGIN_PLAN", "TRUST_PROXY"].sort());
  assert.equal((await store.getCustomer(c.id))?.status, "active");
  assert.equal(mailer.sent.length, 1);
  const logged = JSON.stringify(log.lines);
  assert.ok(logged.includes("dry-run: would call Railway"));
  assert.ok(!logged.includes("${{secret"), "no variable values in the plan");
  assert.ok(!logged.includes(mailer.sent[0]?.text.split("/setup/")[1]?.slice(0, 20) ?? "never"), "setup token not logged");
});

test("admin: basic auth required, failed sign-ins are throttled, actions need CSRF and a typed confirmation", async () => {
  const h = harness();
  await h.send("subscription.active.json");
  await h.drain();
  const [c] = await h.store.listCustomers();
  assert.ok(c);
  const auth = (pw: string) => ({ authorization: "Basic " + Buffer.from(`owner:${pw}`).toString("base64") });
  const get = (headers: Record<string, string>, ip = "192.0.2.1") => h.app({ method: "GET", path: "/admin", headers, body: Buffer.alloc(0), ip });

  assert.equal((await get({})).status, 401);
  const ok = await get(auth("admin-password-for-tests"));
  assert.equal(ok.status, 200);
  assert.ok(ok.body?.includes(c.slug));
  assert.ok(ok.body?.includes("merchant@example.com"));

  for (let i = 0; i < 10; i++) await get(auth("wrong-password"), "192.0.2.99");
  assert.equal((await get(auth("admin-password-for-tests"), "192.0.2.99")).status, 429, "locked out after 10 failures");

  const csrf = /name="csrf" value="([^"]+)"/.exec(ok.body ?? "")?.[1] ?? "";
  const post = (action: string, form: string, origin = "https://control.example.com") =>
    h.app({ method: "POST", path: `/admin/customers/${c.id}/${action}`, headers: { ...auth("admin-password-for-tests"), origin }, body: Buffer.from(form), ip: "192.0.2.1" });
  assert.equal((await post("deprovision", `csrf=bad&confirm=${c.slug}`)).status, 403);
  assert.equal((await post("deprovision", `csrf=${csrf}&confirm=${c.slug}`, "https://evil.example")).status, 403);
  assert.equal((await post("deprovision", `csrf=${csrf}&confirm=wrong`)).status, 400);
  assert.equal((await post("deprovision", `csrf=${csrf}&confirm=${c.slug}`)).status, 303);
  await h.drain();
  assert.equal((await h.store.getCustomer(c.id))?.status, "deleted");
  assert.equal(h.fake.services.size, 0);
});

test("admin retry runs a provisioning that keeps failing at once instead of after its backoff", async () => {
  const h = harness();
  h.fake.failNext.set("serviceCreate", 1000);
  await h.send("subscription.active.json");
  for (let i = 0; i < 10; i++) {
    h.advance(3_600_000);
    await h.drain();
  }
  let [c] = await h.store.listCustomers();
  assert.equal(c?.status, "provisioning", "provisioning never gives up");
  assert.match(c?.lastError ?? "", /serviceCreate: HTTP 429/);
  h.fake.failNext.clear();
  assert.ok(c);
  h.advance(60_000); // job is waiting on its backoff
  assert.equal(await h.controller.adminRetry(c.id), true);
  await h.drain();
  h.advance(31_000);
  await h.drain();
  [c] = await h.store.listCustomers();
  assert.equal(c?.status, "active");
});

test("unknown routes 404, webhook GET 405, health 200", async () => {
  const h = harness();
  const r = (method: string, path: string) => h.app({ method, path, headers: {}, body: Buffer.alloc(0), ip: "x" });
  assert.equal((await r("GET", "/nope")).status, 404);
  assert.equal((await r("GET", "/webhooks/polar")).status, 405);
  assert.equal((await r("GET", "/health")).status, 200);
});

test("behind the proxy the client is the LAST X-Forwarded-For entry, not a made-up first one", () => {
  assert.equal(forwardedClient(undefined, "6.6.6.6, 203.0.113.9"), "203.0.113.9");
  assert.equal(forwardedClient(undefined, "203.0.113.9"), "203.0.113.9");
  assert.equal(forwardedClient("198.51.100.1", "6.6.6.6, 203.0.113.9"), "198.51.100.1");
  assert.equal(forwardedClient(undefined, undefined), undefined);
});
