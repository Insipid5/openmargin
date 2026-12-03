import assert from "node:assert/strict";
import { test } from "node:test";
import { PgStore, MemoryStore, type Customer, type Store } from "../src/store.js";
import { fixture, harness, signedRequest } from "./helpers.js";

/**
 * Store contract, run against MemoryStore always and against PgStore when TEST_DATABASE_URL
 * points at a scratch Postgres (CI starts one). Each run uses a fresh schema.
 */
const url = process.env.TEST_DATABASE_URL;
const stores: [string, () => Promise<Store>][] = [["memory", async () => new MemoryStore()]];
if (url) stores.push(["postgres", async () => new PgStore(url, `cc_test_${process.pid}_${Math.floor(Math.random() * 1e6)}`)]);

const customer = (over: Partial<Customer> = {}): Customer => ({
  id: "11111111-2222-4333-8444-555555555555",
  subscriptionId: "sub-1",
  polarCustomerId: "cus-1",
  email: "a@example.com",
  productId: "prod-founding-monthly",
  plan: "founding",
  status: "pending",
  slug: "om-abcdefgh",
  railway: {},
  createdAt: new Date("2026-12-01T00:00:00Z"),
  updatedAt: new Date("2026-12-01T00:00:00Z"),
  ...over,
});

for (const [name, make] of stores) {
  test(`${name} store: events are recorded once`, async () => {
    const s = await make();
    await s.init();
    assert.equal(await s.recordEvent("e1", "subscription.active"), true);
    assert.equal(await s.recordEvent("e1", "subscription.active"), false);
    await s.forgetEvent("e1");
    assert.equal(await s.recordEvent("e1", "subscription.active"), true);
    await s.close();
  });

  test(`${name} store: a claim that crashed before it was handled can be claimed again; a handled one never`, async () => {
    const s = await make();
    await s.init();
    assert.equal(await s.recordEvent("crash", "subscription.active"), true);
    // Still being handled (claimed just now): a parallel retry is a duplicate.
    assert.equal(await s.recordEvent("crash", "subscription.active"), false);
    // The process died between "recorded" and "handled"; 6 minutes later Polar retries.
    if (s instanceof MemoryStore) s.ageEvent("crash", 6 * 60_000);
    else await (s as unknown as { sql: (t: TemplateStringsArray) => Promise<unknown> }).sql`update events set received_at = now() - interval '6 minutes'`;
    assert.equal(await s.recordEvent("crash", "subscription.active"), true, "the retry is handled, not dropped as a duplicate");
    await s.markEventProcessed("crash");
    if (s instanceof MemoryStore) s.ageEvent("crash", 60 * 60_000);
    else await (s as unknown as { sql: (t: TemplateStringsArray) => Promise<unknown> }).sql`update events set received_at = now() - interval '1 hour'`;
    assert.equal(await s.recordEvent("crash", "subscription.active"), false, "a handled event stays a duplicate");
    await s.close();
  });

  test(`${name} store: customers round-trip, including json refs and cleared fields`, async () => {
    const s = await make();
    await s.init();
    await s.insertCustomer(customer());
    await assert.rejects(s.insertCustomer(customer({ id: "99999999-2222-4333-8444-555555555555", slug: "om-other" })));
    const u = await s.updateCustomer(customer().id, { status: "active", railway: { appServiceId: "svc", dbDeployed: true }, setupTokenHash: "h", setupExpiresAt: new Date("2026-12-10T00:00:00Z") });
    assert.equal(u.status, "active");
    assert.deepEqual(u.railway, { appServiceId: "svc", dbDeployed: true });
    assert.equal((await s.bySetupTokenHash("h"))?.id, customer().id);
    assert.equal((await s.bySubscription("sub-1"))?.email, "a@example.com");
    assert.equal((await s.byPolarCustomer("cus-1")).length, 1);
    assert.equal(await s.burnSetupToken(customer().id, "h"), true);
    assert.equal(await s.burnSetupToken(customer().id, "h"), false, "second use fails");
    const after = await s.getCustomer(customer().id);
    assert.equal(after?.setupTokenHash, undefined);
    assert.ok(after?.setupUsedAt instanceof Date);
    assert.equal(after?.setupExpiresAt?.toISOString(), "2026-12-10T00:00:00.000Z");
    const cleared = await s.updateCustomer(customer().id, { setupUsedAt: undefined, name: undefined });
    assert.equal(cleared.setupUsedAt, undefined);
    await s.close();
  });

  test(`${name} store: jobs are claimed once, locked, retried, rescheduled and cancelled`, async () => {
    const s = await make();
    await s.init();
    await s.insertCustomer(customer());
    const t0 = new Date("2026-12-03T10:00:00Z");
    await s.enqueue("provision", customer().id, { a: 1 }, t0);
    await s.enqueue("email", customer().id, { template: "welcome" }, new Date(t0.getTime() + 60_000));
    const [j] = await s.claimJobs(10, 600_000, t0);
    assert.ok(j);
    assert.equal(j.kind, "provision");
    assert.deepEqual(j.payload, { a: 1 });
    assert.equal(j.attempts, 1);
    assert.equal((await s.claimJobs(10, 600_000, t0)).length, 0, "locked");
    await s.failJob(j.id, "boom", new Date(t0.getTime() + 30_000));
    assert.equal((await s.claimJobs(10, 600_000, new Date(t0.getTime() + 30_000)))[0]?.attempts, 2);
    await s.rescheduleJob(j.id, new Date(t0.getTime() + 90_000));
    const again = await s.claimJobs(10, 600_000, new Date(t0.getTime() + 90_000));
    assert.equal(again.length, 2);
    assert.equal(again.find((x) => x.id === j.id)?.attempts, 2, "a reschedule does not count as an attempt");
    await s.completeJob(j.id);
    assert.equal(await s.hasOpenJob("provision", customer().id), false);
    assert.equal(await s.hasOpenJob("email", customer().id), true);
    await s.cancelJobs(customer().id, ["email"]);
    assert.equal(await s.hasOpenJob("email", customer().id), false);
    // wakeJobs: a provision waiting on its backoff (and still locked by a crashed run) is due again at once.
    await s.enqueue("provision", customer().id, {}, new Date(t0.getTime() + 3_600_000));
    const [locked] = await s.claimJobs(10, 600_000, new Date(t0.getTime() + 3_600_000));
    assert.ok(locked);
    await s.enqueue("email", customer().id, {}, new Date(t0.getTime() + 7_200_000));
    assert.equal(await s.wakeJobs(["provision"], t0, customer().id), 1);
    const woken = await s.claimJobs(10, 600_000, t0);
    assert.deepEqual(woken.map((x) => x.kind), ["provision"], "only the provision job is woken; its lock is gone");
    await s.close();
  });

  test(`${name} store: full lifecycle (provision, setup link, revoke, deletion)`, async () => {
    const s = await make();
    await s.init();
    const h = harness({}, s);
    assert.equal((await h.app(signedRequest(fixture("subscription.active.json")))).status, 202);
    await h.drain();
    h.advance(31_000);
    await h.drain();
    const [c] = await h.store.listCustomers();
    assert.equal(c?.status, "active");
    const token = /setup\/([A-Za-z0-9_-]+)/.exec(h.mailer.sent[0]?.text ?? "")?.[1];
    const post = () => h.app({ method: "POST", path: `/setup/${token}`, headers: {}, body: Buffer.alloc(0), ip: "x" });
    assert.equal((await post()).status, 200);
    assert.equal((await post()).status, 410);
    await h.app(signedRequest(fixture("subscription.revoked.json")));
    await h.drain();
    h.advance(15 * 86_400_000);
    await h.controller.sweep();
    await h.drain();
    assert.equal((await h.store.getCustomer(c?.id ?? ""))?.status, "deleted");
    assert.equal(h.fake.services.size, 0);
    await s.close();
  });
}
