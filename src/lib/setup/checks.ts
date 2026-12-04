/**
 * The guided setup's checks: from what is stored (and, on "Check again", what Shopify and Meta
 * answer live) to a status per step, a plain "what to do" for every problem and a progress score.
 * Pure and client-safe; the loader is src/lib/setup/data.ts.
 */

export const SETUP_STEPS = ["store", "shopify", "costs", "meta", "pixel", "digest"] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number];

/** Steps the owner may skip (the number is right without them). */
export const OPTIONAL_STEPS: readonly SetupStepId[] = ["meta", "pixel", "digest"];

export type CheckStatus = "pass" | "warn" | "fail" | "todo";

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  /** What was found, in numbers where possible. */
  detail: string;
  /** What to do about a warn or fail, and where. */
  fix?: string;
  href?: string;
}

export interface SetupStep {
  id: SetupStepId;
  title: string;
  optional: boolean;
  /** Minutes the step usually takes. */
  minutes: number;
  weight: number;
  status: "done" | "skipped" | "attention" | "todo";
  checks: Check[];
}

export interface SetupInput {
  now: Date;
  skipped: readonly string[];
  store: { name: string; currency: string; timezone: string; confirmed: boolean };
  shopify: {
    connected: boolean;
    shop: string | null;
    currency: string | null;
    timezone: string | null;
    /** Missing required scopes, from the last connect or live check. */
    missingScopes: string[];
    /** read_all_orders not granted (only 60 days of orders). */
    historyLimited: boolean;
    lastRun: { status: "running" | "success" | "error"; message: string | null; at: Date; records: number } | null;
    orders: number;
    firstOrderDay: string | null;
    /** Result of the last "Check again" (a live call to Shopify), if one was made in this visit. */
    live?: { ok: boolean; error?: string } | null;
  };
  costs: {
    /** Variants sold in the last 30 days. */
    variantsSold: number;
    /** Of those, variants with no unit cost anywhere (they use the default COGS %). */
    uncostedSold: number;
    examples: string[];
    defaultCogsPercent: number;
    /** Yesterday (or the last day with orders): net revenue + tax against Shopify's order totals. */
    reconcile: { day: string; ours: number; shopify: number; difference: number; orders: number } | null;
    currency: string;
    gatewaysWithoutFee: string[];
    methodsWithoutRate: string[];
  };
  meta: {
    connected: boolean;
    account: string | null;
    lastRun: { status: "running" | "success" | "error"; message: string | null; at: Date; records: number } | null;
    warning: string | null;
    live?: { ok: boolean; error?: string } | null;
  };
  pixel: { installed: boolean; lastEventAt: Date | null; origins: number };
  digest: { enabled: boolean; channels: number; lastError: string | null; goal: number | null };
}

const STEP_META: Record<SetupStepId, { title: string; minutes: number; weight: number }> = {
  store: { title: "Your store", minutes: 1, weight: 10 },
  shopify: { title: "Connect Shopify", minutes: 5, weight: 30 },
  costs: { title: "Check costs and revenue", minutes: 3, weight: 25 },
  meta: { title: "Connect Meta Ads", minutes: 2, weight: 15 },
  pixel: { title: "Install the pixel", minutes: 2, weight: 10 },
  digest: { title: "Daily digest", minutes: 1, weight: 10 },
};

const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
};

const hoursAgo = (now: Date, d: Date) => (now.getTime() - d.getTime()) / 3_600_000;
const ago = (now: Date, d: Date) => {
  const h = hoursAgo(now, d);
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};

/** The scopes named in a stored Shopify warning ("…missing these Admin API scopes: read_customers, read_inventory. …"). */
export function scopesFromWarning(warning: string | null | undefined): string[] {
  const m = /missing these Admin API scopes: ([^.]+)\./.exec(warning ?? "");
  return m
    ? m[1]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

function stepStatus(id: SetupStepId, checks: Check[], skipped: readonly string[]): SetupStep["status"] {
  if (OPTIONAL_STEPS.includes(id) && skipped.includes(id)) return "skipped";
  if (checks.some((c) => c.status === "fail")) return "attention";
  if (checks.some((c) => c.status === "todo")) return "todo";
  return "done";
}

export function evaluateSetup(input: SetupInput): { steps: SetupStep[]; score: number; minutesLeft: number; next: SetupStepId | null } {
  const { now } = input;
  const steps: SetupStep[] = [];
  const add = (id: SetupStepId, checks: Check[]) =>
    steps.push({ id, ...STEP_META[id], optional: OPTIONAL_STEPS.includes(id), status: stepStatus(id, checks, input.skipped), checks });

  // 1. Store
  const s = input.store;
  const shopCurrencyDiffers = Boolean(input.shopify.currency && input.shopify.currency !== s.currency);
  add("store", [
    {
      id: "store-basics",
      label: "Name, currency and time zone",
      status: s.confirmed || input.shopify.connected ? (shopCurrencyDiffers ? "fail" : "pass") : "todo",
      detail: `${s.name}: ${s.currency}, ${s.timezone}.`,
      fix: shopCurrencyDiffers
        ? `Shopify reports ${input.shopify.currency}; set the store currency to ${input.shopify.currency} so orders and costs are in one currency.`
        : s.confirmed || input.shopify.connected
          ? undefined
          : "Check them and press Save. Connecting Shopify fills in the shop's currency and time zone.",
      href: "/stores",
    },
  ]);

  // 2. Shopify
  const sh = input.shopify;
  const shopifyChecks: Check[] = [];
  const authFailed =
    sh.live?.ok === false ||
    (sh.lastRun?.status === "error" && /401|403|access token|credentials|Invalid API key|unauthori[sz]ed/i.test(sh.lastRun.message ?? ""));
  shopifyChecks.push({
    id: "shopify-token",
    label: "Credentials work",
    status: !sh.connected ? "todo" : authFailed ? "fail" : "pass",
    detail: !sh.connected
      ? "Not connected yet."
      : authFailed
        ? `Shopify refused them: ${sh.live?.error ?? sh.lastRun?.message ?? "unknown error"}`
        : `Connected to ${sh.shop}${sh.live?.ok ? ", checked live just now" : ""}.`,
    fix: authFailed ? "Paste the client ID and secret again (Dev Dashboard › your app › Settings), or a new Admin API access token." : undefined,
  });
  if (sh.connected) {
    shopifyChecks.push({
      id: "shopify-scopes",
      label: "Scopes granted",
      status: sh.missingScopes.length ? "fail" : "pass",
      detail: sh.missingScopes.length
        ? `Missing: ${sh.missingScopes.join(", ")}.`
        : "read_orders, read_products, read_inventory and read_customers are granted.",
      fix: sh.missingScopes.length
        ? `Add ${sh.missingScopes.join(", ")} to the app version in the Dev Dashboard, release it, approve the update on the store, then press Check again.`
        : undefined,
      href: "https://dev.shopify.com/dashboard",
    });
    shopifyChecks.push({
      id: "shopify-history",
      label: "Order history (read_all_orders)",
      status: sh.historyLimited ? "warn" : "pass",
      detail: sh.historyLimited ? "Only the last 60 days of orders: read_all_orders is not granted." : "Full order history is readable.",
      fix: sh.historyLimited
        ? "Optional. Request access to Read all orders in the app's API access requests, add read_all_orders to a new version, release it and reconnect."
        : undefined,
      href: "https://dev.shopify.com/dashboard",
    });
    const running = sh.lastRun?.status === "running";
    shopifyChecks.push({
      id: "shopify-sync",
      label: "First sync",
      status: sh.orders > 0 ? "pass" : running || !sh.lastRun ? "todo" : sh.lastRun.status === "error" ? "fail" : "warn",
      detail:
        sh.orders > 0
          ? `${sh.orders.toLocaleString("en-US")} orders synced${sh.firstOrderDay ? `, the oldest from ${sh.firstOrderDay}` : ""}.`
          : running
            ? "The first sync is running; large stores take a few minutes."
            : sh.lastRun?.status === "error"
              ? `The sync failed: ${sh.lastRun.message}`
              : sh.lastRun
                ? "The sync finished but found no orders."
                : "Not started yet.",
      fix:
        sh.orders > 0 || running
          ? undefined
          : sh.lastRun?.status === "error"
            ? "Open the Sync log for the full message, fix it and press Sync now."
            : "A new store without orders is fine; otherwise check that the app is installed on this shop.",
      href: "/sync",
    });
  }
  add("shopify", shopifyChecks);

  // 3. Costs and revenue
  const c = input.costs;
  const share = c.variantsSold > 0 ? c.uncostedSold / c.variantsSold : 0;
  const costChecks: Check[] = [];
  if (!sh.connected || sh.orders === 0) {
    costChecks.push({ id: "costs-wait", label: "Needs orders", status: "todo", detail: "These checks run on the synced orders: connect Shopify first." });
  } else {
    costChecks.push({
      id: "costs-cogs",
      label: "Product costs",
      status: c.uncostedSold === 0 ? "pass" : share <= 0.1 ? "warn" : "fail",
      detail:
        c.variantsSold === 0
          ? "No variants sold in the last 30 days."
          : c.uncostedSold === 0
            ? `All ${c.variantsSold} variants sold in the last 30 days have a unit cost.`
            : `${c.uncostedSold} of ${c.variantsSold} variants sold in the last 30 days (${Math.round(share * 100)}%) have no cost and use the default ${c.defaultCogsPercent}% of price${c.examples.length ? `: ${c.examples.slice(0, 3).join(", ")}` : ""}.`,
      fix: c.uncostedSold ? "Add them in the COGS ledger, or import your costs from Shopify's product export or your current tool." : undefined,
      href: c.uncostedSold ? "/import?target=cogs" : undefined,
    });
    const r = c.reconcile;
    costChecks.push({
      id: "costs-reconcile",
      label: "Revenue matches Shopify",
      status: !r ? "todo" : Math.abs(r.difference) < 0.01 ? "pass" : "warn",
      detail: !r
        ? "No orders yesterday to compare."
        : Math.abs(r.difference) < 0.01
          ? `${r.day}: net revenue + tax ${money(r.ours, c.currency)} equals Shopify's order totals ${money(r.shopify, c.currency)} (${r.orders} orders).`
          : `${r.day}: Shopify's order totals ${money(r.shopify, c.currency)}, ours ${money(r.ours, c.currency)}, a difference of ${money(r.difference, c.currency)}.`,
      fix: r && Math.abs(r.difference) >= 0.01 ? "Tips, duties and gift cards cause small differences. Data health lists the orders behind it." : undefined,
      href: r && Math.abs(r.difference) >= 0.01 ? "/data-health?range=7" : undefined,
    });
    const gaps = [...c.methodsWithoutRate.map((m) => `shipping "${m}"`), ...c.gatewaysWithoutFee.map((g) => `gateway "${g}"`)];
    costChecks.push({
      id: "costs-fees",
      label: "Shipping and payment fees",
      status: gaps.length ? "warn" : "pass",
      detail: gaps.length
        ? `Seen in your orders without a rule of their own: ${gaps.slice(0, 4).join(", ")}${gaps.length > 4 ? ` and ${gaps.length - 4} more` : ""}. They use the default fee and the shipping the customer paid.`
        : "Every shipping method and payment gateway in your orders has a cost.",
      fix: gaps.length ? "Enter what you really pay per shipping method and gateway under Costs & settings." : undefined,
      href: gaps.length ? "/settings" : undefined,
    });
  }
  add("costs", costChecks);

  // 4. Meta
  const m = input.meta;
  const metaFailed = m.live?.ok === false || m.lastRun?.status === "error";
  add("meta", [
    {
      id: "meta-token",
      label: "Token works",
      status: !m.connected ? "todo" : metaFailed ? "fail" : "pass",
      detail: !m.connected
        ? "Not connected. Skip this if you do not advertise on Meta."
        : metaFailed
          ? `Meta refused the last request: ${m.live?.error ?? m.lastRun?.message}`
          : `Ad account ${m.account}${m.lastRun ? `, synced ${ago(now, m.lastRun.at)} (${m.lastRun.records.toLocaleString("en-US")} rows)` : ", first sync starting"}.`,
      fix: metaFailed ? "Create a system-user token that does not expire (Business settings › System users) with ads_read and paste it again." : undefined,
    },
    ...(m.connected && m.warning ? [{ id: "meta-note", label: "Currency", status: "warn" as const, detail: m.warning }] : []),
  ]);

  // 5. Pixel
  const p = input.pixel;
  const fresh = p.lastEventAt && hoursAgo(now, p.lastEventAt) < 48;
  add("pixel", [
    {
      id: "pixel-events",
      label: "Pixel events arriving",
      status: !p.installed || !p.lastEventAt ? "todo" : fresh ? "pass" : "warn",
      detail: !p.installed
        ? "Not set up. Optional: it adds attribution per channel and campaign."
        : !p.lastEventAt
          ? "Set up, but no event has arrived yet."
          : `Last event ${ago(now, p.lastEventAt)}.`,
      fix:
        p.installed && !fresh
          ? "Open a product page of your shop in a browser that accepts cookies; if nothing arrives, check the allowed shop addresses."
          : undefined,
      href: "/attribution/pixel",
    },
  ]);

  // 6. Digest
  const d = input.digest;
  add("digest", [
    {
      id: "digest-channel",
      label: "Somewhere to send it",
      status: d.channels > 0 ? (d.lastError ? "warn" : "pass") : "todo",
      detail:
        d.channels > 0
          ? `${d.channels} channel${d.channels === 1 ? "" : "s"}${d.lastError ? `; the last send failed: ${d.lastError}` : ""}.`
          : "No email, Slack, Discord or Telegram channel yet.",
      href: "/digest",
    },
    {
      id: "digest-on",
      label: "Daily digest on",
      status: d.enabled ? "pass" : "todo",
      detail: d.enabled ? "Yesterday's receipt goes out every morning." : "Off.",
    },
    {
      id: "digest-goal",
      label: "Monthly profit goal",
      status: d.goal !== null ? "pass" : "warn",
      detail:
        d.goal !== null
          ? `Set: ${money(d.goal, input.store.currency)} a month. The digest and Today show the pace.`
          : "Not set. Optional: Today and the digest then show whether the month is on pace.",
      href: "/today",
    },
  ]);

  const counted = steps.filter((x) => x.status !== "skipped");
  const total = counted.reduce((n, x) => n + x.weight, 0);
  const done = counted.filter((x) => x.status === "done").reduce((n, x) => n + x.weight, 0);
  const score = total ? Math.round((done / total) * 100) : 100;
  const open = steps.filter((x) => x.status === "todo" || x.status === "attention");
  return { steps, score, minutesLeft: open.reduce((n, x) => n + x.minutes, 0), next: open[0]?.id ?? null };
}
