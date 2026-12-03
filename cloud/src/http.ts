/**
 * HTTP routes on plain node:http.
 *   POST /webhooks/polar          Polar webhooks (Standard Webhooks signature)
 *   GET|POST /setup/:token        one-time owner password page (fallback until the app has BOOTSTRAP_TOKEN)
 *   GET /admin, POST /admin/...   owner dashboard (basic auth)
 *   GET /health                   liveness
 *   GET /status.json              read-only numbers for the owner's monitoring (Bearer CONTROL_STATUS_TOKEN; no emails or names)
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Config } from "./config.js";
import type { Controller } from "./controller.js";
import { hmac, safeEqual } from "./crypto.js";
import type { Logger } from "./log.js";
import { parseEvent, PayloadError } from "./polar.js";
import { scrub } from "./log.js";
import { RateLimiter } from "./ratelimit.js";
import type { Customer, Store } from "./store.js";
import { verifyWebhook, WebhookVerificationError } from "./webhook.js";

const MAX_BODY = 1024 * 1024;

export interface Request {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: Buffer;
  ip: string;
}

export interface Response {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "cache-control": "no-store",
};

const json = (status: number, body: unknown): Response => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const html = (status: number, body: string, extra: Record<string, string> = {}): Response => ({
  status,
  headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", ...extra },
  body,
});

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);

const page = (title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:72rem;padding:0 1rem;color:#111}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:.4rem .5rem;text-align:left;vertical-align:top;font-size:13px}code{background:#f3f3f3;padding:.1rem .3rem}button{cursor:pointer}form{display:inline}.ok{color:#080}.bad{color:#b00}.muted{color:#777}.secret{font:20px/1.4 monospace;background:#f3f3f3;padding:.6rem 1rem;display:inline-block;user-select:all}</style></head><body>${inner}</body></html>`;

export interface AppDeps {
  cfg: Config;
  store: Store;
  controller: Controller;
  log: Logger;
}

export function createApp({ cfg, store, controller, log }: AppDeps) {
  const webhookLimit = new RateLimiter(300, 60_000);
  const setupLimit = new RateLimiter(10, 60_000);
  const authFailures = new RateLimiter(10, 15 * 60_000);
  const csrf = hmac(cfg.controlSecret, "admin-csrf");

  async function webhook(req: Request): Promise<Response> {
    if (!webhookLimit.take(req.ip)) return json(429, { error: "rate limited" });
    let headers;
    try {
      headers = verifyWebhook(cfg.polarWebhookSecret, { id: req.headers["webhook-id"], timestamp: req.headers["webhook-timestamp"], signature: req.headers["webhook-signature"] }, req.body);
    } catch (err) {
      if (err instanceof WebhookVerificationError) {
        log.warn("webhook rejected", { reason: err.message, ip: req.ip });
        return json(403, { error: "invalid signature" });
      }
      throw err;
    }
    let event;
    try {
      event = parseEvent(JSON.parse(req.body.toString("utf8")));
    } catch (err) {
      if (err instanceof SyntaxError || err instanceof PayloadError) {
        log.warn("webhook payload invalid", { webhookId: headers.id, reason: err.message });
        return json(400, { error: "invalid payload" });
      }
      throw err;
    }
    if (!event) return json(202, { ignored: true });
    if (!(await store.recordEvent(headers.id, event.type))) {
      log.info("duplicate webhook ignored", { webhookId: headers.id, type: event.type });
      return json(200, { duplicate: true });
    }
    try {
      await controller.handleEvent(event);
      await store.markEventProcessed(headers.id);
    } catch (err) {
      // Not recorded as processed, so Polar's retry gets another chance.
      await store.forgetEvent(headers.id).catch(() => {});
      log.error("webhook handling failed", { webhookId: headers.id, type: event.type, err });
      return json(500, { error: "temporary failure" });
    }
    log.info("webhook processed", { webhookId: headers.id, type: event.type, subscription: event.subscriptionId });
    return json(202, { ok: true });
  }

  async function setup(req: Request, token: string): Promise<Response> {
    if (!setupLimit.take(req.ip)) return html(429, page("Too many requests", "<p>Too many requests. Wait a minute and try again.</p>"));
    const gone = html(
      410,
      page("Link used", `<h1>This link has already been used or has expired</h1><p>For your security it works only once. Reply to the welcome email${cfg.mail.supportEmail ? ` or write to ${esc(cfg.mail.supportEmail)}` : ""} and we send you a new one.</p>`),
    );
    if (req.method === "GET") {
      const c = await controller.findSetup(token);
      if (!c) return gone;
      // GET never burns the link: mail scanners open links before people do.
      return html(
        200,
        page(
          "Your OpenMargin password",
          `<h1>Your OpenMargin Cloud password</h1><p>Your instance: <a href="${esc(c.url)}">${esc(c.url)}</a></p><p>The password is shown <b>once</b>. Have a password manager ready.</p><p>On your first sign-in you enter your email address and this password; that email becomes the owner account.</p><form method="post"><button type="submit">Show my password</button></form>`,
        ),
      );
    }
    const result = await controller.revealPassword(token);
    if (!result) return gone;
    return html(
      200,
      page(
        "Your OpenMargin password",
        `<h1>Save this password now</h1><p class="secret">${esc(result.password)}</p><p>This page will not show it again.</p><h2>First sign-in</h2><ol><li>Open <a href="${esc(result.url)}/login">${esc(result.url)}/login</a>.</li><li>Enter <b>your email address</b> and <b>this password</b>.</li><li>That email becomes the <b>owner account</b> of your instance, so use the address you want to sign in with from now on (for example ${esc(result.email)}).</li><li>Choose your own password under Your account. This one then only works as the owner's recovery password.</li></ol>`,
      ),
    );
  }

  function authorized(req: Request): boolean {
    const h = req.headers.authorization ?? "";
    if (!h.startsWith("Basic ")) return false;
    const decoded = Buffer.from(h.slice(6), "base64").toString("utf8");
    const i = decoded.indexOf(":");
    if (i < 0) return false;
    const userOk = safeEqual(decoded.slice(0, i), cfg.admin.user);
    const passOk = safeEqual(decoded.slice(i + 1), cfg.admin.password);
    return userOk && passOk;
  }

  async function admin(req: Request): Promise<Response> {
    if (authFailures.blocked(req.ip)) return json(429, { error: "too many failed sign-ins" });
    if (!authorized(req)) {
      authFailures.take(req.ip);
      if (req.headers.authorization) log.warn("admin sign-in failed", { ip: req.ip });
      return { status: 401, headers: { "www-authenticate": 'Basic realm="cloud control", charset="UTF-8"' }, body: "Unauthorized" };
    }
    if (req.method === "POST") {
      const m = /^\/admin\/customers\/([0-9a-f-]{36})\/(retry|deprovision|setup-link)$/.exec(req.path);
      if (!m) return json(404, { error: "not found" });
      const origin = req.headers.origin;
      if (origin && origin !== cfg.publicUrl) return json(403, { error: "bad origin" });
      const form = new URLSearchParams(req.body.toString("utf8"));
      if (!safeEqual(form.get("csrf") ?? "", csrf)) return json(403, { error: "bad csrf token" });
      const [, id, action] = m as unknown as [string, string, string];
      let ok = false;
      if (action === "retry") ok = await controller.adminRetry(id);
      if (action === "setup-link") ok = await controller.adminNewSetupLink(id);
      if (action === "deprovision") {
        const c = await store.getCustomer(id);
        if (!c || form.get("confirm") !== c.slug) return html(400, page("Not confirmed", `<p>Type the slug exactly to confirm deletion. <a href="/admin">Back</a></p>`));
        ok = await controller.adminDeprovision(id);
      }
      log.info("admin action", { action, customer: id, ok });
      return { status: 303, headers: { location: `/admin?done=${action}&ok=${ok}` } };
    }
    if (req.path !== "/admin") return json(404, { error: "not found" });
    return html(200, renderAdmin(await store.listCustomers(), csrf, cfg));
  }

  /**
   * Read-only status for monitoring (oss-forge `manage`). Counts and per-instance state only: no email,
   * name, Polar ids, setup tokens or Railway ids. Errors are scrubbed. 404 while CONTROL_STATUS_TOKEN is unset.
   */
  async function status(req: Request): Promise<Response> {
    if (!cfg.statusToken) return json(404, { error: "not found" });
    if (authFailures.blocked(req.ip)) return json(429, { error: "too many failed attempts" });
    const h = req.headers.authorization ?? "";
    if (!h.startsWith("Bearer ") || !safeEqual(h.slice(7).trim(), cfg.statusToken)) {
      authFailures.take(req.ip);
      return json(401, { error: "unauthorized" });
    }
    const customers = await store.listCustomers();
    const jobs = await store.jobStats();
    const by = (key: (c: Customer) => string) => {
      const m: Record<string, number> = {};
      for (const c of customers) m[key(c)] = (m[key(c)] ?? 0) + 1;
      return m;
    };
    const live = customers.filter((c) => c.status === "active" || c.status === "cancel_scheduled");
    return json(200, {
      generatedAt: new Date().toISOString(),
      dryRun: cfg.dryRun,
      customers: {
        total: customers.length,
        byStatus: by((c) => c.status),
        byPlan: by((c) => c.plan),
        unhealthy: live.filter((c) => c.lastHealthAt && !c.lastHealthOk).length,
      },
      instances: customers.map((c) => ({
        slug: c.slug,
        plan: c.plan,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
        lastHealthAt: c.lastHealthAt?.toISOString() ?? null,
        lastHealthOk: c.lastHealthOk ?? null,
        lastError: c.lastError ? scrub(c.lastError).slice(0, 300) : null,
      })),
      jobs: { open: jobs.open, retrying: jobs.retrying.map((j) => ({ kind: j.kind, attempts: j.attempts, lastError: scrub(j.lastError).slice(0, 300) })) },
    });
  }

  return async function handle(req: Request): Promise<Response> {
    const path = req.path;
    if (path === "/status.json") return req.method === "GET" ? status(req) : json(405, { error: "method not allowed" });
    if (path === "/health" && req.method === "GET") return json(200, { ok: true, dryRun: cfg.dryRun });
    if (path === "/webhooks/polar") return req.method === "POST" ? webhook(req) : json(405, { error: "method not allowed" });
    const setupMatch = /^\/setup\/([A-Za-z0-9_-]{1,200})$/.exec(path);
    if (setupMatch && (req.method === "GET" || req.method === "POST")) return setup(req, setupMatch[1] as string);
    if (path === "/admin" || path.startsWith("/admin/")) return admin(req);
    return json(404, { error: "not found" });
  };
}

const fmt = (d?: Date) => (d ? d.toISOString().replace("T", " ").slice(0, 16) : "-");

export function renderAdmin(customers: Customer[], csrf: string, cfg: Config): string {
  const counts = new Map<string, number>();
  for (const c of customers) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
  const rows = customers
    .map((c) => {
      const health = c.lastHealthAt ? `<span class="${c.lastHealthOk ? "ok" : "bad"}">${c.lastHealthOk ? "ok" : "down"}</span> <span class="muted">${fmt(c.lastHealthAt)}</span>` : "-";
      const actions = [
        ["failed", "pending", "provisioning"].includes(c.status)
          ? `<form method="post" action="/admin/customers/${c.id}/retry"><input type="hidden" name="csrf" value="${csrf}"><button>Retry</button></form>`
          : "",
        ["active", "cancel_scheduled", "pending_deletion"].includes(c.status)
          ? `<form method="post" action="/admin/customers/${c.id}/setup-link"><input type="hidden" name="csrf" value="${csrf}"><button title="New owner password and a new welcome email">New setup link</button></form>`
          : "",
        c.status !== "deleted"
          ? `<form method="post" action="/admin/customers/${c.id}/deprovision"><input type="hidden" name="csrf" value="${csrf}"><input name="confirm" size="11" placeholder="type ${esc(c.slug)}" aria-label="Type the slug to confirm"><button>Delete now</button></form>`
          : "",
      ].join(" ");
      return `<tr><td><code>${esc(c.slug)}</code><br><span class="muted">${esc(c.id)}</span></td><td>${esc(c.email)}${c.name ? `<br>${esc(c.name)}` : ""}</td><td>${esc(c.plan)}</td><td><b>${esc(c.status)}</b>${c.deleteAfter && c.status === "pending_deletion" ? `<br>delete after ${fmt(c.deleteAfter)}` : ""}${c.lastError ? `<br><span class="bad">${esc(c.lastError)}</span>` : ""}</td><td>${c.url ? `<a href="${esc(c.url)}" rel="noreferrer">${esc(c.url.replace("https://", ""))}</a>` : "-"}</td><td>${fmt(c.createdAt)}</td><td>${health}</td><td>${c.welcomeSentAt ? fmt(c.welcomeSentAt) : "-"}${c.setupUsedAt ? `<br><span class="muted">link used</span>` : ""}</td><td>${actions}</td></tr>`;
    })
    .join("");
  const summary = [...counts].map(([s, n]) => `${esc(s)}: ${n}`).join(" · ") || "no customers yet";
  return page(
    "Cloud control",
    `<h1>OpenMargin Cloud control</h1><p>${summary}${cfg.dryRun ? ' · <b class="bad">DRY RUN: Railway is not called</b>' : ""} · grace ${cfg.graceDays} days · region ${esc(cfg.railway.region)}</p>
<table><thead><tr><th>Instance</th><th>Customer</th><th>Plan</th><th>Status</th><th>URL</th><th>Created (UTC)</th><th>Last health</th><th>Welcome sent</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>
<p class="muted">"Delete now" removes the Railway service, database and volume at once. It does not cancel the Polar subscription; do that in Polar first.</p>`,
  );
}

/** Adapts node:http to the handler: body limit, client address, headers. */
export function nodeHandler(handle: (req: Request) => Promise<Response>, cfg: Config, log: Logger) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY && !aborted) {
        aborted = true;
        res.writeHead(413, SECURITY_HEADERS).end();
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      const url = new URL(req.url ?? "/", "http://local");
      const forwarded = cfg.trustProxy ? forwardedClient(req.headers["x-real-ip"] as string | undefined, req.headers["x-forwarded-for"] as string | undefined) : undefined;
      const headers: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : v;
      handle({ method: req.method ?? "GET", path: url.pathname, headers, body: Buffer.concat(chunks), ip: forwarded || req.socket.remoteAddress || "unknown" })
        .then((r) => {
          res.writeHead(r.status, { ...SECURITY_HEADERS, ...r.headers });
          res.end(r.body ?? "");
        })
        .catch((err) => {
          log.error("request failed", { path: url.pathname, err });
          if (!res.headersSent) res.writeHead(500, { ...SECURITY_HEADERS, "content-type": "application/json" });
          res.end('{"error":"internal error"}');
        });
    });
  };
}

/**
 * The client address behind one trusted proxy. The LAST X-Forwarded-For entry is the one the proxy
 * added; anything before it was sent by the client and can be made up (to dodge the rate limits).
 */
export function forwardedClient(realIp: string | undefined, xff: string | undefined): string | undefined {
  return realIp?.trim() || xff?.split(",").at(-1)?.trim() || undefined;
}
