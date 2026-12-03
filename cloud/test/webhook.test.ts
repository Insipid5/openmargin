import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEvent } from "../src/polar.js";
import { sign, signingKeys, verifyWebhook, WebhookVerificationError } from "../src/webhook.js";
import { fixture, signedRequest, WEBHOOK_SECRET } from "./helpers.js";

const now = 1_800_000_000;
const headersFor = (body: string, secret = WEBHOOK_SECRET, id = "msg_1", ts = String(now)) => {
  const key = signingKeys(secret)[0] as Buffer;
  return { id, timestamp: ts, signature: `v1,${sign(key, id, ts, body)}` };
};

test("Standard Webhooks reference vector verifies", () => {
  // From the Standard Webhooks specification / reference libraries.
  const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
  const body = Buffer.from('{"test": 2432232314}');
  const h = { id: "msg_p5jXN8AQM9LWM0D4loKWxJek", timestamp: "1614265330", signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=" };
  assert.equal(verifyWebhook(secret, h, body, 1614265330).id, h.id);
});

test("valid signature on a recorded Polar payload is accepted", () => {
  const body = fixture("subscription.active.json");
  assert.doesNotThrow(() => verifyWebhook(WEBHOOK_SECRET, headersFor(body), Buffer.from(body), now));
});

test("legacy Polar key scheme (UTF-8 bytes of the whole whsec_ string) is accepted", () => {
  const body = fixture("subscription.active.json");
  const legacyKey = Buffer.from(WEBHOOK_SECRET, "utf8");
  const sig = sign(legacyKey, "msg_2", String(now), body);
  assert.doesNotThrow(() => verifyWebhook(WEBHOOK_SECRET, { id: "msg_2", timestamp: String(now), signature: `v1,${sig}` }, Buffer.from(body), now));
});

test("one of several space-separated signatures may match (key rotation)", () => {
  const body = "{}";
  const good = headersFor(body);
  const multi = { ...good, signature: `v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= ${good.signature}` };
  assert.doesNotThrow(() => verifyWebhook(WEBHOOK_SECRET, multi, Buffer.from(body), now));
});

test("bad signatures are rejected", () => {
  const body = fixture("subscription.active.json");
  const good = headersFor(body);
  const cases: [string, Partial<typeof good>, string][] = [
    ["tampered body", good, body.replace("prod-founding-monthly", "prod-growth-monthly")],
    ["wrong secret", headersFor(body, "whsec_" + Buffer.from("another-secret-entirely-000000").toString("base64")), body],
    ["signature for another id", { ...good, id: "msg_other" }, body],
    ["v0 scheme only", { ...good, signature: good.signature.replace("v1,", "v0,") }, body],
    ["garbage", { ...good, signature: "v1,not-base64!!" }, body],
    ["missing signature", { id: good.id, timestamp: good.timestamp }, body],
    ["missing id", { timestamp: good.timestamp, signature: good.signature }, body],
  ];
  for (const [name, h, b] of cases) {
    assert.throws(() => verifyWebhook(WEBHOOK_SECRET, h, Buffer.from(b), now), WebhookVerificationError, name);
  }
});

test("timestamps more than 5 minutes off are rejected (replay)", () => {
  const body = "{}";
  assert.throws(() => verifyWebhook(WEBHOOK_SECRET, headersFor(body, WEBHOOK_SECRET, "m", String(now - 301)), Buffer.from(body), now), /tolerance/);
  assert.throws(() => verifyWebhook(WEBHOOK_SECRET, headersFor(body, WEBHOOK_SECRET, "m", String(now + 301)), Buffer.from(body), now), /tolerance/);
  assert.throws(() => verifyWebhook(WEBHOOK_SECRET, headersFor(body, WEBHOOK_SECRET, "m", "12abc"), Buffer.from(body), now), /timestamp/);
});

test("signedRequest helper produces headers the verifier accepts", () => {
  const req = signedRequest("{}");
  assert.doesNotThrow(() =>
    verifyWebhook(WEBHOOK_SECRET, { id: req.headers["webhook-id"], timestamp: req.headers["webhook-timestamp"], signature: req.headers["webhook-signature"] }, req.body),
  );
});

test("recorded payloads parse into subscription events", () => {
  const active = parseEvent(JSON.parse(fixture("subscription.active.json")));
  assert.ok(active);
  assert.equal(active.type, "subscription.active");
  assert.equal(active.email, "merchant@example.com", "email is lower-cased");
  assert.equal(active.productId, "prod-founding-monthly");
  assert.equal(active.customerId, "c0ffee00-1111-4222-8333-444455556666");
  assert.equal(active.currentPeriodEnd?.toISOString(), "2027-01-03T10:00:00.000Z");

  const canceled = parseEvent(JSON.parse(fixture("subscription.canceled.period-end.json")));
  assert.equal(canceled?.cancelAtPeriodEnd, true);
  assert.equal(canceled?.status, "active");

  assert.equal(parseEvent(JSON.parse(fixture("order.created.json"))), null, "other event types are ignored");
  assert.throws(() => parseEvent({ type: "subscription.active", data: { id: "x" } }), /lacks/);
});
