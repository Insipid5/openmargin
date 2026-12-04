import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import type { Request } from "../src/http.js";
import { harness, testEnv } from "./helpers.js";

const TOKEN = "status-token-for-tests-0123456789abcdef";
const get = (auth?: string): Request => ({ method: "GET", path: "/status.json", headers: auth ? { authorization: auth } : {}, body: Buffer.alloc(0), ip: "203.0.113.9" });

test("status.json: 404 until CONTROL_STATUS_TOKEN is set; short tokens are refused", async () => {
  const h = harness();
  assert.equal((await h.app(get(`Bearer ${TOKEN}`))).status, 404);
  assert.throws(() => loadConfig(testEnv({ CONTROL_STATUS_TOKEN: "short" })), /CONTROL_STATUS_TOKEN/);
});

test("status.json: needs the bearer token, then returns counts without emails or names", async () => {
  const h = harness({ CONTROL_STATUS_TOKEN: TOKEN });
  await h.send("subscription.active.json");
  await h.drain();
  await h.drain();
  assert.equal((await h.app(get())).status, 401);
  assert.equal((await h.app(get("Bearer wrong-token"))).status, 401);
  const res = await h.app(get(`Bearer ${TOKEN}`));
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body as string);
  assert.equal(body.customers.total, 1);
  assert.equal(Object.values(body.customers.byStatus as Record<string, number>).reduce((a, b) => a + b, 0), 1);
  assert.equal(body.instances.length, 1);
  assert.equal(body.jobs.open >= 0, true);
  const customer = (await h.store.listCustomers())[0];
  assert.ok(customer);
  assert.ok(!(res.body as string).includes(customer.email), "no email in status");
  assert.ok(!(res.body as string).includes(customer.subscriptionId), "no Polar ids in status");
  assert.equal((await h.app({ ...get(`Bearer ${TOKEN}`), method: "POST" })).status, 405);
});

test("status.json: failed attempts are rate limited per address", async () => {
  const h = harness({ CONTROL_STATUS_TOKEN: TOKEN });
  for (let i = 0; i < 10; i++) await h.app(get("Bearer nope"));
  assert.equal((await h.app(get(`Bearer ${TOKEN}`))).status, 429);
});
