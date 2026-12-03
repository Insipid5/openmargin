import { describe, expect, it } from "vitest";
import { brevoMailer, mailProblem, mailTransport, parseFrom, resendMailer } from "@/lib/notify/http-mail";
import { sendToChannel } from "@/lib/notify/channels";

function fakeFetch(status = 200, body: unknown = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const msg = { from: "OpenMargin <profit@example.com>", to: ["a@example.com", "b@example.com"], subject: "Digest", text: "Net profit 10", html: "<pre>Net profit 10</pre>" };

describe("digest email over HTTPS", () => {
  it("Resend: bearer key, all recipients, text and html", async () => {
    const { f, calls } = fakeFetch();
    await resendMailer("re_secret", f).sendMail(msg);
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer re_secret");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ from: msg.from, to: msg.to, subject: "Digest", text: "Net profit 10" });
  });

  it("Brevo: api-key header, sender split into name and address", async () => {
    const { f, calls } = fakeFetch(201);
    await brevoMailer("xkeysib-secret", f).sendMail(msg);
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((calls[0]!.init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-secret");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ sender: { name: "OpenMargin", email: "profit@example.com" }, to: [{ email: "a@example.com" }, { email: "b@example.com" }], textContent: "Net profit 10" });
  });

  it("errors carry the provider's message, never the key", async () => {
    const { f } = fakeFetch(401, { message: "Invalid API key" });
    const err = await resendMailer("re_secret", f).sendMail(msg).catch((e: Error) => e);
    expect(String(err)).toContain("Resend answered HTTP 401: Invalid API key");
    expect(String(err)).not.toContain("re_secret");
    const err2 = await brevoMailer("xkeysib-secret", fakeFetch(400, { message: "sender not verified" }).f).sendMail(msg).catch((e: Error) => e);
    expect(String(err2)).toContain("Brevo answered HTTP 400: sender not verified");
  });

  it("picks Resend, then Brevo, then SMTP, and needs a sender for the APIs", () => {
    expect(mailTransport({ resendApiKey: "re_x", brevoApiKey: "b", smtpUrl: "smtp://x" })).toBe("resend");
    expect(mailTransport({ brevoApiKey: "b", smtpUrl: "smtp://x" })).toBe("brevo");
    expect(mailTransport({ smtpUrl: "smtp://x" })).toBe("smtp");
    expect(mailTransport({})).toBeNull();
    expect(mailProblem({ brevoApiKey: "b" })).toMatch(/SMTP_FROM/);
    expect(mailProblem({ brevoApiKey: "b", from: "a@b.c" })).toBeNull();
    expect(mailProblem({})).toMatch(/RESEND_API_KEY or BREVO_API_KEY/);
    expect(parseFrom("a@b.c")).toEqual({ email: "a@b.c" });
  });

  it("the email channel sends through the HTTPS mailer", async () => {
    const { f, calls } = fakeFetch();
    await sendToChannel({ kind: "email", to: ["owner@example.com"] }, "Subject", "Body", { fetch: (() => Promise.reject(new Error("no"))) as never, mailer: resendMailer("re_k", f), from: "x@example.com" });
    expect(JSON.parse(String(calls[0]!.init.body)).to).toEqual(["owner@example.com"]);
  });
});
