import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError, loadConfig } from "../src/config.js";
import { BrevoMailer, LogMailer, ResendMailer, SmtpMailer, makeMailer, parseFrom } from "../src/mail.js";
import { testEnv } from "./helpers.js";

const KEY = "re_test_key_that_must_never_be_logged";

test("config: either RESEND_API_KEY or SMTP_URL is required outside dry-run", () => {
  assert.throws(() => loadConfig(testEnv({ SMTP_URL: "" })), /BREVO_API_KEY, RESEND_API_KEY or SMTP_URL/);
  assert.equal(loadConfig(testEnv({ SMTP_URL: "", RESEND_API_KEY: KEY })).mail.resendApiKey, KEY);
  // Brevo and Resend refuse a made-up sender: MAIL_FROM is required with a key.
  assert.throws(() => loadConfig(testEnv({ SMTP_URL: "", RESEND_API_KEY: KEY, MAIL_FROM: "" })), /MAIL_FROM must be set/);
  assert.throws(() => loadConfig(testEnv({ SMTP_URL: "", BREVO_API_KEY: "xkeysib-secret", MAIL_FROM: "" })), /MAIL_FROM must be set/);
  assert.throws(() => loadConfig(testEnv({ RESEND_API_KEY: "not-a-resend-key" })), ConfigError);
  assert.doesNotThrow(() => loadConfig(testEnv({ SMTP_URL: "", DRY_RUN: "true" })));
});

test("makeMailer prefers Resend, then SMTP, then the log mailer", () => {
  assert.ok(makeMailer({ resendApiKey: KEY, smtpUrl: "smtp://x", from: "a@b.c" }) instanceof ResendMailer);
  assert.ok(makeMailer({ brevoApiKey: "xkeysib-1", smtpUrl: "smtp://x", from: "a@b.c" }) instanceof BrevoMailer);
  assert.ok(makeMailer({ smtpUrl: "smtp://x", from: "a@b.c" }) instanceof SmtpMailer);
  assert.ok(makeMailer({ from: "a@b.c" }) instanceof LogMailer);
});

test("ResendMailer posts one email over HTTPS with the key as a bearer token", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
  }) as unknown as typeof fetch;
  await new ResendMailer(KEY, "OpenMargin Cloud <cloud@example.com>", fake).send({ to: "m@shop.com", subject: "Hi", text: "Body" });
  assert.equal(calls.length, 1);
  const c = calls[0]!;
  assert.equal(c.url, "https://api.resend.com/emails");
  assert.equal((c.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(String(c.init.body)), { from: "OpenMargin Cloud <cloud@example.com>", to: ["m@shop.com"], subject: "Hi", text: "Body" });
});

test("ResendMailer throws on an error answer without the key in the message", async () => {
  const fake = (async () => new Response(JSON.stringify({ message: "The domain is not verified" }), { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(new ResendMailer(KEY, "x@y.z", fake).send({ to: "a@b.c", subject: "s", text: "t" }), (e: Error) => /HTTP 403: The domain is not verified/.test(e.message) && !e.message.includes(KEY));
});

test("BrevoMailer sends from a single verified address with the api-key header", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ messageId: "<1@brevo>" }), { status: 201 });
  }) as unknown as typeof fetch;
  await new BrevoMailer("xkeysib-secret", "OpenMargin Cloud <team.x@gmail.com>", fake).send({ to: "m@shop.com", subject: "Hi", text: "Body" });
  const c = calls[0]!;
  assert.equal(c.url, "https://api.brevo.com/v3/smtp/email");
  assert.equal((c.init.headers as Record<string, string>)["api-key"], "xkeysib-secret");
  assert.deepEqual(JSON.parse(String(c.init.body)), { sender: { name: "OpenMargin Cloud", email: "team.x@gmail.com" }, to: [{ email: "m@shop.com" }], subject: "Hi", textContent: "Body" });
  assert.deepEqual(parseFrom("a@b.c"), { email: "a@b.c" });
  assert.equal(loadConfig(testEnv({ SMTP_URL: "", BREVO_API_KEY: "xkeysib-k" })).mail.brevoApiKey, "xkeysib-k");
});
