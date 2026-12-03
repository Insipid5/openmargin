import assert from "node:assert/strict";
import { test } from "node:test";
import { Controller, SWEEP_CONCURRENCY } from "../src/controller.js";
import { instanceCronSecret } from "../src/crypto.js";
import { MemoryStore } from "../src/store.js";
import { fixture, harness, signedRequest } from "./helpers.js";

const DAY = 86_400_000;

async function provisioned(h: ReturnType<typeof harness>) {
  const res = await h.send("subscription.active.json");
  assert.equal(res.status, 202);
  await h.drain(); // provision
  h.advance(31_000);
  await h.drain(); // await_health -> welcome email
  const [c] = await h.store.listCustomers();
  assert.ok(c);
  return c;
}

test("paid subscription becomes a private instance: Postgres + volume + app in the EU, HOSTED=true, secrets, domain, welcome email", async () => {
  const h = harness();
  const c = await provisioned(h);

  assert.equal(c.status, "active");
  assert.equal(c.plan, "founding");
  assert.match(c.slug, /^om-[a-z0-9]{8}$/);
  assert.equal(c.url, `https://${c.slug}-production.up.railway.app`);

  // Order matters: database before app, region and volume before anything deploys.
  const ops = h.fake.ops().filter((o) => o !== "projectServices" && o !== "projectToken");
  assert.deepEqual(ops, [
    "serviceCreate",
    "serviceInstanceUpdate",
    "volumeCreate",
    "variables",
    "serviceInstanceUpdate", // source: image, environment-scoped (serviceConnect is refused for project tokens)
    "serviceInstanceDeployV2",
    "serviceCreate",
    "serviceInstanceUpdate",
    "variables",
    "serviceInstanceUpdate", // source: repo
    "deploymentTriggers",
    "deploymentTriggerCreate", // branch
    "serviceInstanceDeployV2",
    "domains",
    "serviceDomainCreate",
  ]);
  const updates = h.fake.calls.filter((x) => x.op === "serviceInstanceUpdate" && !(x.variables.input as Record<string, unknown>).source).map((x) => x.variables.input);
  for (const u of updates) assert.deepEqual((u as Record<string, unknown>).multiRegionConfig, { "europe-west4-drams3a": { numReplicas: 1 } });
  const vol = h.fake.calls.find((x) => x.op === "volumeCreate")?.variables.input as Record<string, unknown>;
  assert.equal(vol.mountPath, "/var/lib/postgresql/data");
  assert.equal(vol.region, "europe-west4-drams3a");

  const app = h.fake.services.get(c.railway.appServiceId as string);
  const db = h.fake.services.get(c.railway.dbServiceId as string);
  assert.ok(app && db);
  assert.equal(db.name, `${c.slug}-db`);
  assert.deepEqual(db.source, { image: "ghcr.io/railwayapp-templates/postgres-ssl:18" });
  assert.deepEqual(app.source, { repo: "Insipid5/openmargin" });
  assert.equal(app.branch, "main");
  assert.ok(!h.fake.ops().includes("serviceConnect"));
  assert.equal(app.variables.HOSTED, "true");
  assert.equal(app.variables.TRUST_PROXY, "1");
  assert.equal(app.variables.OPENMARGIN_PLAN, "founding");
  assert.equal(app.variables.DATABASE_URL, `\${{${c.slug}-db.DATABASE_URL}}`);
  assert.equal(app.variables.APP_SECRET?.length, 48, "rendered by Railway's secret()");
  assert.equal(app.variables.ADMIN_PASSWORD?.length, 24);
  assert.equal(app.variables.CRON_SECRET, instanceCronSecret(h.cfg.controlSecret, c.id));
  assert.equal(db.variables.POSTGRES_PASSWORD?.length, 32);

  // Every call used the project token header, never Bearer.
  for (const call of h.fake.calls) {
    assert.equal(call.headers["project-access-token"], "project-token-that-must-never-be-logged");
    assert.equal(call.headers.authorization, undefined);
  }

  // Welcome email with the one-time link; it was sent once health answered.
  assert.equal(h.mailer.sent.length, 1);
  const mail = h.mailer.sent[0];
  assert.ok(mail);
  assert.equal(mail.to, "merchant@example.com");
  assert.ok(mail.text.includes(c.url as string));
  // Team logins: the first sign-in takes an email + the password, and that email becomes the owner.
  assert.match(mail.text, /\/login and sign in with your email address/);
  assert.match(mail.text, /email you enter becomes the owner account/);
  assert.ok(mail.text.includes("merchant@example.com"));
  assert.ok(h.httpCalls.some((x) => x.url === `${c.url}/api/health`));
});

test("one-time setup link: GET does not burn it, POST shows the password once, then 410", async () => {
  const h = harness();
  const c = await provisioned(h);
  const link = /https:\/\/control\.example\.com\/setup\/([A-Za-z0-9_-]+)/.exec(h.mailer.sent[0]?.text ?? "");
  assert.ok(link, "email holds a cloud-control setup link");
  const path = `/setup/${link[1]}`;
  const req = (method: string) => ({ method, path, headers: {}, body: Buffer.alloc(0), ip: "198.51.100.1" });

  const get1 = await h.app(req("GET"));
  const get2 = await h.app(req("GET"));
  assert.equal(get1.status, 200);
  assert.equal(get2.status, 200, "a mail scanner's GET must not burn the link");
  assert.ok(!get1.body?.includes("S".repeat(24)), "GET never shows the password");
  assert.ok(get1.body?.includes("that email becomes the owner account"), "GET explains the first sign-in");

  const post = await h.app(req("POST"));
  assert.equal(post.status, 200);
  assert.ok(post.body?.includes(h.fake.services.get(c.railway.appServiceId as string)?.variables.ADMIN_PASSWORD as string));
  assert.ok(post.body?.includes("<b>your email address</b> and <b>this password</b>"), "page says: email + this password");
  assert.ok(post.body?.includes("becomes the <b>owner account</b>"), "page says the email becomes the owner");
  assert.ok(post.body?.includes("merchant@example.com"));
  assert.equal((await h.app(req("POST"))).status, 410);
  assert.equal((await h.app(req("GET"))).status, 410);
  const after = await h.store.getCustomer(c.id);
  assert.equal(after?.setupTokenHash, undefined, "only a hash was stored, and it is gone now");
  assert.ok(after?.setupUsedAt);

  // Nothing secret reached the logs.
  const logs = JSON.stringify(h.log.lines);
  assert.ok(!logs.includes(link[1] as string));
  assert.ok(!logs.includes("S".repeat(24)));
  assert.ok(!logs.includes("project-token-that-must-never-be-logged"));
});

test("expired setup link is refused", async () => {
  const h = harness();
  await provisioned(h);
  const token = /setup\/([A-Za-z0-9_-]+)/.exec(h.mailer.sent[0]?.text ?? "")?.[1];
  h.advance(8 * DAY);
  const res = await h.app({ method: "POST", path: `/setup/${token}`, headers: {}, body: Buffer.alloc(0), ip: "x" });
  assert.equal(res.status, 410);
});

test("duplicate webhook deliveries are processed once", async () => {
  const h = harness();
  const first = await h.send("subscription.active.json", "msg_same");
  const second = await h.send("subscription.active.json", "msg_same");
  assert.equal(first.status, 202);
  assert.equal(second.status, 200);
  assert.equal((await h.store.listCustomers()).length, 1);
  // A different delivery of the same state (Polar also sends subscription.updated) does not provision twice.
  await h.send("subscription.active.json", "msg_other");
  await h.drain();
  assert.equal(h.fake.ops().filter((o) => o === "serviceCreate").length, 2, "one db + one app");
});

test("a crash after the webhook was recorded does not turn Polar's retry into a duplicate", async () => {
  const h = harness();
  // Simulate the process dying inside handleEvent: the claim exists, it was never marked handled.
  const original = h.controller.handleEvent.bind(h.controller);
  h.controller.handleEvent = async () => {
    throw new Error("process killed");
  };
  // forgetEvent is what a live process does on an error; a killed process never gets there.
  const forget = h.store.forgetEvent.bind(h.store);
  h.store.forgetEvent = async () => {};
  const crashed = await h.send("subscription.active.json", "msg_crash");
  assert.equal(crashed.status, 500);
  h.controller.handleEvent = original;
  h.store.forgetEvent = forget;
  (h.store as unknown as { ageEvent: (id: string, ms: number) => void }).ageEvent("msg_crash", 6 * 60_000);
  const retry = await h.send("subscription.active.json", "msg_crash");
  assert.equal(retry.status, 202, "the retry is processed");
  assert.equal((await h.store.listCustomers()).length, 1);
  const again = await h.send("subscription.active.json", "msg_crash");
  assert.equal(again.status, 200, "after it was handled, a redelivery is a duplicate");
});

test("unsigned or badly signed webhooks get 403 and change nothing", async () => {
  const h = harness();
  const res = await h.app({
    method: "POST",
    path: "/webhooks/polar",
    headers: { "webhook-id": "x", "webhook-timestamp": String(Math.floor(Date.now() / 1000)), "webhook-signature": "v1,AAAA" },
    body: Buffer.from("{}"),
    ip: "x",
  });
  assert.equal(res.status, 403);
  assert.equal((await h.store.listCustomers()).length, 0);
});

test("incomplete first payment waits; subscription.active then provisions", async () => {
  const h = harness();
  await h.send("subscription.created.incomplete.json");
  await h.drain();
  let [c] = await h.store.listCustomers();
  assert.equal(c?.status, "awaiting_payment");
  assert.equal(h.fake.calls.length, 0);
  await h.send("subscription.active.json");
  await h.drain();
  [c] = await h.store.listCustomers();
  assert.equal(c?.status, "provisioning");
});

test("transient Railway errors are retried and a crashed provision resumes without duplicates", async () => {
  const h = harness();
  h.fake.failNext.set("volumeCreate", 5); // the client gives up after 5 attempts: the job fails once, its retry succeeds
  await h.send("subscription.active.json");
  await h.drain();
  let [c] = await h.store.listCustomers();
  assert.equal(c?.status, "provisioning");
  assert.ok(c?.railway.dbServiceId, "db service id saved before the failure");
  h.advance(31_000); // job backoff
  await h.drain();
  h.advance(31_000);
  await h.drain();
  [c] = await h.store.listCustomers();
  assert.equal(c?.status, "active");
  assert.equal(h.fake.services.size, 2, "no duplicate services after the retry");
  assert.equal(h.fake.volumes.size, 1);
});

test("Railway storing secret() literally falls back to locally generated secrets", async () => {
  const h = harness();
  h.fake.rendersSecrets = false;
  const c = await provisioned(h);
  const app = h.fake.services.get(c.railway.appServiceId as string);
  const db = h.fake.services.get(c.railway.dbServiceId as string);
  assert.ok(!app?.variables.APP_SECRET?.includes("${{"));
  assert.equal(app?.variables.APP_SECRET?.length, 48);
  assert.equal(app?.variables.ADMIN_PASSWORD?.length, 24);
  assert.ok(!db?.variables.POSTGRES_PASSWORD?.includes("${{"));
  assert.ok(h.log.lines.some((l) => l.msg === "Railway did not render secret(); generated locally instead"));
});

test("instance that never becomes healthy is marked failed after the timeout and the owner is alerted", async () => {
  const h = harness({ OWNER_EMAIL: "owner@example.com", HEALTH_TIMEOUT_MINUTES: "2" });
  h.healthy.value = false;
  await h.send("subscription.active.json");
  await h.drain();
  for (let i = 0; i < 20; i++) {
    h.advance(31_000);
    await h.drain();
  }
  // The timeout error is retried with backoff until MAX_JOB_ATTEMPTS, then the customer is failed.
  for (let i = 0; i < 12; i++) {
    h.advance(3_600_000);
    await h.drain();
  }
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "failed");
  assert.ok(h.mailer.sent.some((m) => m.to === "owner@example.com" && m.subject.includes("failed")));
  assert.ok(!h.mailer.sent.some((m) => m.to === "merchant@example.com"), "no welcome email for a broken instance");
});

test("plan upgrade updates OPENMARGIN_PLAN on the instance", async () => {
  const h = harness();
  const c = await provisioned(h);
  await h.send("subscription.updated.upgrade.json");
  await h.drain();
  const after = await h.store.getCustomer(c.id);
  assert.equal(after?.plan, "growth");
  assert.equal(h.fake.services.get(c.railway.appServiceId as string)?.variables.OPENMARGIN_PLAN, "growth");
});

test("cancel at period end -> uncancel keeps the instance; revoke -> grace -> deletion of service, database and volume", async () => {
  const h = harness({ DELETION_GRACE_DAYS: "14" });
  const c = await provisioned(h);

  await h.send("subscription.canceled.period-end.json");
  await h.drain();
  assert.equal((await h.store.getCustomer(c.id))?.status, "cancel_scheduled");
  assert.ok(h.mailer.sent.at(-1)?.text.includes("api/v1/daily.csv"), "cancel email explains the export");

  await h.send("subscription.uncanceled.json");
  await h.drain();
  assert.equal((await h.store.getCustomer(c.id))?.status, "active");

  await h.send("subscription.revoked.json");
  await h.drain();
  let after = await h.store.getCustomer(c.id);
  assert.equal(after?.status, "pending_deletion");
  assert.equal(after?.deleteAfter?.getTime(), h.now().getTime() + 14 * DAY);
  assert.match(h.mailer.sent.at(-1)?.subject ?? "", /will be deleted on/);

  // Daily sweep before the date: nothing is deleted.
  h.advance(13 * DAY);
  await h.controller.sweep();
  await h.drain();
  assert.equal(h.fake.services.size, 2);

  h.advance(1 * DAY + 1000);
  await h.controller.sweep();
  await h.drain();
  after = await h.store.getCustomer(c.id);
  assert.equal(after?.status, "deleted");
  assert.equal(h.fake.services.size, 0);
  assert.equal(h.fake.volumes.size, 0);
  assert.deepEqual(after?.railway, {});
  assert.match(h.mailer.sent.at(-1)?.subject ?? "", /has been deleted/);
});

test("returning customer within the grace period gets the same instance back", async () => {
  const h = harness();
  const c = await provisioned(h);
  await h.send("subscription.revoked.json");
  await h.drain();
  const resub = JSON.parse(fixture("subscription.active.json"));
  resub.data.id = "new-subscription-id";
  resub.timestamp = "2027-01-05T00:00:00Z";
  await h.app(signedRequest(JSON.stringify(resub)));
  await h.drain();
  const all = await h.store.listCustomers();
  assert.equal(all.length, 1);
  assert.equal(all[0]?.status, "active");
  assert.equal(all[0]?.subscriptionId, "new-subscription-id");
  assert.equal(all[0]?.deleteAfter, undefined);
  assert.equal(h.fake.services.size, 2);
  assert.equal(all[0]?.id, c.id);
});

test("revoked before the instance was delivered: deleted at once", async () => {
  const h = harness();
  h.healthy.value = false;
  await h.send("subscription.active.json");
  await h.drain();
  await h.send("subscription.revoked.json");
  await h.drain();
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "deleted");
  assert.equal(h.fake.services.size, 0);
  assert.equal(h.mailer.sent.length, 0);
});

test("unknown product is not provisioned and the owner is alerted", async () => {
  const h = harness({ OWNER_EMAIL: "owner@example.com" });
  const body = JSON.parse(fixture("subscription.active.json"));
  body.data.product_id = "prod-someone-elses";
  await h.app(signedRequest(JSON.stringify(body)));
  await h.drain();
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "failed");
  assert.equal(h.fake.calls.length, 0);
  assert.ok(h.mailer.sent.some((m) => m.to === "owner@example.com"));
});

test("stale out-of-order events are ignored", async () => {
  const h = harness();
  const c = await provisioned(h);
  await h.send("subscription.canceled.period-end.json"); // 2026-12-20
  await h.send("subscription.updated.upgrade.json"); // 2026-12-10, arrives late
  await h.drain();
  const after = await h.store.getCustomer(c.id);
  assert.equal(after?.plan, "founding");
  assert.equal(after?.status, "cancel_scheduled");
});

test("hourly sweep checks health and triggers each instance's sync with its own CRON_SECRET", async () => {
  const h = harness();
  const c = await provisioned(h);
  h.httpCalls.length = 0;
  await h.controller.sweep();
  assert.deepEqual(
    h.httpCalls.map((x) => [x.method, x.url]),
    [
      ["GET", `${c.url}/api/health`],
      ["POST", `${c.url}/api/cron/sync?async=1`],
    ],
  );
  assert.equal(h.httpCalls[1]?.headers?.authorization, `Bearer ${instanceCronSecret(h.cfg.controlSecret, c.id)}`);
});

test("a deletion that keeps failing goes back to pending_deletion, alerts the owner, and the sweep retries it", async () => {
  const h = harness({ OWNER_EMAIL: "owner@example.com" });
  const c = await provisioned(h);
  await h.send("subscription.revoked.json");
  await h.drain();
  h.advance(15 * DAY);
  h.fake.failNext.set("serviceDelete", 10_000);
  await h.controller.sweep();
  for (let i = 0; i < 12; i++) {
    h.advance(3_600_000);
    await h.drain();
  }
  let after = await h.store.getCustomer(c.id);
  assert.equal(after?.status, "pending_deletion");
  assert.ok(h.mailer.sent.some((m) => m.to === "owner@example.com" && m.subject.includes("deprovision failed")));
  h.fake.failNext.clear();
  await h.controller.sweep();
  await h.drain();
  after = await h.store.getCustomer(c.id);
  assert.equal(after?.status, "deleted");
  assert.equal(h.fake.services.size, 0);
});

test("the sweep starts syncs in the background, 10 customers at a time, and a 202 is not a warning", async () => {
  const h = harness();
  const base = (await provisioned(h)) as Parameters<typeof h.store.insertCustomer>[0];
  for (let i = 0; i < 24; i++) {
    const n = String(i).padStart(2, "0");
    await h.store.insertCustomer({ ...base, id: `11111111-2222-4333-8444-5555555555${n}`, subscriptionId: `sub-${n}`, slug: `om-sweep${n}`, url: `https://om-sweep${n}.example.com` });
  }
  let inFlight = 0;
  let maxInFlight = 0;
  const posts: string[] = [];
  const http = async (url: string, init?: { method?: string }) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (init?.method === "POST") {
      posts.push(url);
      return { status: 202 };
    }
    return { status: 200 };
  };
  const controller = new Controller({ cfg: h.cfg, store: h.store, railway: h.railway, mailer: h.mailer, log: h.log, http, now: h.now });
  const started = Date.now();
  await controller.sweep();
  assert.equal(posts.length, 25, "every running instance got its sync");
  assert.ok(posts.every((u) => u.endsWith("/api/cron/sync?async=1")));
  assert.equal(maxInFlight, SWEEP_CONCURRENCY, "customers are handled in parallel, at most 10 at once");
  assert.ok(Date.now() - started < 25 * 2 * 5, "not one after the other");
  assert.equal(h.log.lines.filter((l) => l.msg === "instance sync was not accepted").length, 0);
});

test("a full Railway project fails the provision with a clear error before any service is created", async () => {
  const h = harness({ RAILWAY_MAX_SERVICES: "4" });
  for (const n of ["control", "control-db", "om-other"]) h.fake.services.set(`svc-${n}`, { name: n, variables: {} });
  await h.send("subscription.active.json");
  for (let i = 0; i < 10; i++) {
    await h.drain();
    h.advance(3_600_000);
  }
  assert.equal(h.fake.ops().filter((o) => o === "serviceCreate").length, 0, "no half-built instance");
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "provisioning", "keeps retrying until the owner makes room");
  assert.match(c?.lastError ?? "", /Railway project is full: 3 of 4 services/);
  assert.equal(await h.store.hasOpenJob("provision", c?.id ?? ""), true);
});

/** The production state of 2026-12-03: database service + volume created, no source, never deployed. */
async function halfCreated(h: ReturnType<typeof harness>, status: "failed" | "provisioning") {
  await h.send("subscription.active.json");
  let [c] = await h.store.listCustomers();
  assert.ok(c);
  await h.store.cancelJobs(c.id, ["provision"]); // the old job gave up
  const dbId = "d8b28ae3-23a8-4fbd-9fd8-4444f0f9b28f";
  h.fake.services.set(dbId, { name: `${c.slug}-db`, variables: { POSTGRES_PASSWORD: "${{secret(32)}}" } });
  h.fake.volumes.set("ed3efa49-f3b9-4c72-9e05-cc11de60a6a0", dbId);
  c = await h.store.updateCustomer(c.id, {
    status,
    railway: { dbServiceId: dbId, dbVolumeId: "ed3efa49-f3b9-4c72-9e05-cc11de60a6a0" },
    lastError: "provision failed",
    provisionStartedAt: new Date("2026-12-03T09:00:00Z"),
  });
  return c;
}

test("the half-created production customer (db service + volume, no source, failed) completes after boot, reusing both", async () => {
  const h = harness();
  const c0 = await halfCreated(h, "failed");
  await h.controller.resumeOnBoot();
  await h.drain();
  h.advance(31_000);
  await h.drain();
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "active");
  assert.equal(c?.railway.dbServiceId, c0.railway.dbServiceId, "database service reused");
  assert.equal(c?.railway.dbVolumeId, c0.railway.dbVolumeId, "volume reused");
  assert.equal(h.fake.volumes.size, 1, "no second volume");
  assert.equal([...h.fake.services.values()].filter((s) => s.name === `${c0.slug}-db`).length, 1, "no second database service");
  assert.ok(!h.fake.ops().includes("volumeCreate"));
  assert.deepEqual(h.fake.services.get(c0.railway.dbServiceId as string)?.source, { image: "ghcr.io/railwayapp-templates/postgres-ssl:18" });
  assert.ok(h.mailer.sent.some((m) => m.to === "merchant@example.com" && /setup/i.test(m.text)), "welcome email");
  assert.ok(h.log.lines.some((l) => String(l.msg).startsWith(`resuming provisioning of ${c0.slug}`)));
});

test("the hourly sweep resumes a customer left without a job, no admin password needed", async () => {
  const h = harness();
  await halfCreated(h, "provisioning");
  await h.controller.sweep();
  await h.drain();
  h.advance(31_000);
  await h.drain();
  const [c] = await h.store.listCustomers();
  assert.equal(c?.status, "active");
});

test("a provision that keeps failing retries forever (capped backoff), alerts the owner once, logs the error in the message; boot runs it at once", async () => {
  const h = harness({ OWNER_EMAIL: "owner@example.com" });
  h.fake.failNext.set("serviceCreate", 100_000);
  await h.send("subscription.active.json");
  for (let i = 0; i < 40; i++) {
    h.advance(15 * 60_000);
    await h.drain();
  }
  let [c] = await h.store.listCustomers();
  assert.equal(c?.status, "provisioning");
  assert.equal((h.store as MemoryStore).openJobs().find((j) => j.kind === "provision")?.attempts, 40);
  assert.equal(h.mailer.sent.filter((m) => m.to === "owner@example.com").length, 1, "one alert, not one per attempt");
  const warn = h.log.lines.find((l) => String(l.msg).startsWith("provision job failed (attempt 1), will retry at"));
  assert.match(String(warn?.msg), /: serviceCreate: HTTP 429$/);
  // The fix is deployed: the job runs on boot, not after its 15-minute backoff.
  h.fake.failNext.clear();
  h.advance(60_000);
  await h.controller.resumeOnBoot();
  await h.drain();
  h.advance(31_000);
  await h.drain();
  [c] = await h.store.listCustomers();
  assert.equal(c?.status, "active");
});

test("when rendering variables fails, the secret check reads the stored values and replaces literal secret()", async () => {
  const h = harness();
  h.fake.rendersSecrets = false;
  h.fake.renderFails = true;
  await h.send("subscription.active.json");
  await h.drain();
  const [c] = await h.store.listCustomers();
  const db = h.fake.services.get(c?.railway.dbServiceId as string);
  assert.equal(db?.variables.POSTGRES_PASSWORD?.length, 32);
  assert.ok(!db?.variables.POSTGRES_PASSWORD?.includes("${{"));
  assert.ok(h.fake.calls.some((x) => x.op === "variables" && x.variables.unrendered === true));
});
