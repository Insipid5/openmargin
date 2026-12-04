import type { AlertKind } from "@/db/schema";
import { addDays, toDayKey } from "@/lib/metrics/dates";
import type { DayKey, Summary } from "@/lib/metrics/types";

export interface TriggeredAlert {
  kind: AlertKind;
  message: string;
}

export interface DigestInput {
  appName: string;
  currency: string;
  day: DayKey;
  summary: Pick<Summary, "netRevenue" | "cogs" | "shippingCost" | "paymentFees" | "adSpend" | "fixedCosts" | "netProfit" | "orders" | "mer" | "breakEvenRoas">;
  /** Average net profit per day over the 7 days before `day`. */
  avg7NetProfit: number | null;
  topProduct?: { title: string; grossProfit: number } | null;
  bottomProduct?: { title: string; grossProfit: number } | null;
  losingCampaign?: { name: string; spend: number; estimatedProfit: number | null } | null;
  alerts: TriggeredAlert[];
  /** Month to date against the monthly profit goal (the Today screen's line); absent without a goal. */
  goalLine?: string | null;
}

const WIDTH = 44;

export function fmtMoney(n: number, currency: string): string {
  const s = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  return n < 0 ? `-${s}` : s;
}

function row(label: string, value: string): string {
  return `${label}${" ".repeat(Math.max(1, WIDTH - label.length - value.length))}${value}`;
}

/** Breaks a sentence into lines of at most `width` characters, at spaces. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Short weekday and date, e.g. "Tue, 2 Dec 2026", for a store day. */
export function dayLabel(day: DayKey): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

/** The daily digest as a monospaced plain-text receipt (fits a phone screen in Telegram or Slack). */
export function buildDigest(input: DigestInput): string {
  const m = (n: number) => fmtMoney(n, input.currency);
  const s = input.summary;
  const rule = "-".repeat(WIDTH);
  const lines = [
    `${input.appName} daily receipt · ${dayLabel(input.day)}`,
    rule,
    row("Net revenue", m(s.netRevenue)),
    row("Cost of goods", m(-s.cogs)),
    row("Shipping & fulfilment", m(-s.shippingCost)),
    row("Payment fees", m(-s.paymentFees)),
    row("Ad spend", m(-s.adSpend)),
    row("Fixed costs", m(-s.fixedCosts)),
    rule,
    row("Net profit", m(s.netProfit)),
  ];
  if (input.avg7NetProfit !== null) {
    const diff = s.netProfit - input.avg7NetProfit;
    const pct = input.avg7NetProfit !== 0 ? ` (${diff >= 0 ? "+" : ""}${Math.round((diff / Math.abs(input.avg7NetProfit)) * 100)}%)` : "";
    lines.push(row("vs 7-day average", `${m(input.avg7NetProfit)}${pct}`));
  }
  const x = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)}x`);
  lines.push(`Orders ${s.orders} · MER ${x(s.mer)} · break-even ${x(s.breakEvenRoas)}`);
  if (input.goalLine) lines.push("", ...wrap(`Goal: ${input.goalLine}`, WIDTH));
  const extras: string[] = [];
  if (input.topProduct) extras.push(row(`Top: ${cut(input.topProduct.title, 26)}`, m(input.topProduct.grossProfit)));
  if (input.bottomProduct) extras.push(row(`Bottom: ${cut(input.bottomProduct.title, 23)}`, m(input.bottomProduct.grossProfit)));
  if (input.losingCampaign) {
    const c = input.losingCampaign;
    extras.push(`Losing campaign: ${cut(c.name, WIDTH - 17)}`);
    extras.push(`  ${m(c.spend)} spend${c.estimatedProfit !== null ? `, est. ${m(c.estimatedProfit)} profit` : ""}`);
  }
  if (extras.length) lines.push("", ...extras);
  if (input.alerts.length) lines.push("", "Alerts", ...input.alerts.map((a) => `! ${a.message}`));
  return lines.join("\n");
}

export interface AlertRuleInput {
  kind: AlertKind;
  enabled: boolean;
  threshold: number | null;
}

export interface SyncStatus {
  provider: string;
  lastSuccessAt: Date | null;
  lastStatus: "success" | "error" | "running" | null;
  lastError?: string | null;
}

export interface AlertContext {
  currency: string;
  day: DayKey;
  summary: Pick<Summary, "netProfit" | "mer" | "breakEvenRoas" | "adSpend">;
  /** Average daily ad spend over the 7 days before `day`. */
  avg7AdSpend: number | null;
  syncs: SyncStatus[];
  /** Variants sold recently with no unit cost anywhere (they use the default COGS %). */
  missingCogs: { count: number; examples: string[] };
  now: Date;
}

export const ALERT_DEFAULTS: Record<AlertKind, { label: string; threshold: number | null; unit: "money" | "%" | "hours" | null; describe: string }> = {
  profit_below: { label: "Net profit below", threshold: 0, unit: "money", describe: "Yesterday's net profit is below this amount." },
  roas_below_breakeven: {
    label: "MER below break-even",
    threshold: null,
    unit: null,
    describe: "Yesterday's MER was below the break-even MER: ads lost money after product, shipping and fees.",
  },
  spend_spike: { label: "Ad spend spike", threshold: 50, unit: "%", describe: "Yesterday's ad spend is this much above the 7-day daily average." },
  sync_failing: { label: "Sync failing", threshold: 24, unit: "hours", describe: "The last sync failed, or a source has not synced for this many hours." },
  missing_cogs: { label: "Missing COGS", threshold: null, unit: null, describe: "Variants sold in the last 7 days have no unit cost and use the default COGS %." },
};

const PROVIDER_NAME: Record<string, string> = { meta: "Meta", shopify: "Shopify" };

/** Which enabled rules fire for this context, with a one-line message each. */
export function evaluateAlerts(rules: readonly AlertRuleInput[], ctx: AlertContext): TriggeredAlert[] {
  const m = (n: number) => fmtMoney(n, ctx.currency);
  const out: TriggeredAlert[] = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const t = rule.threshold ?? ALERT_DEFAULTS[rule.kind].threshold;
    switch (rule.kind) {
      case "profit_below": {
        const line = t ?? 0;
        if (ctx.summary.netProfit < line) out.push({ kind: rule.kind, message: `Net profit ${m(ctx.summary.netProfit)} on ${ctx.day} is below ${m(line)}.` });
        break;
      }
      case "roas_below_breakeven": {
        const { mer, breakEvenRoas, adSpend } = ctx.summary;
        if (adSpend <= 0) break;
        if (breakEvenRoas === null) out.push({ kind: rule.kind, message: `Orders on ${ctx.day} did not cover product, shipping and fees, so no ad spend paid off.` });
        else if (mer !== null && mer < breakEvenRoas)
          out.push({ kind: rule.kind, message: `MER ${mer.toFixed(2)}x on ${ctx.day} is below break-even ${breakEvenRoas.toFixed(2)}x.` });
        break;
      }
      case "spend_spike": {
        const avg = ctx.avg7AdSpend;
        if (avg === null || avg <= 0) break;
        if (ctx.summary.adSpend > avg * (1 + (t ?? 50) / 100)) {
          out.push({
            kind: rule.kind,
            message: `Ad spend ${m(ctx.summary.adSpend)} on ${ctx.day} is ${Math.round((ctx.summary.adSpend / avg - 1) * 100)}% above the 7-day average of ${m(avg)}.`,
          });
        }
        break;
      }
      case "sync_failing": {
        const hours = t ?? 24;
        for (const s of ctx.syncs) {
          const name = PROVIDER_NAME[s.provider] ?? s.provider;
          if (s.lastStatus === "error") out.push({ kind: rule.kind, message: `${name} sync failed${s.lastError ? `: ${cut(s.lastError, 120)}` : "."}` });
          else if (!s.lastSuccessAt || ctx.now.getTime() - s.lastSuccessAt.getTime() > hours * 3_600_000)
            out.push({ kind: rule.kind, message: `${name} has not synced for more than ${hours} hours.` });
        }
        break;
      }
      case "missing_cogs": {
        const { count, examples } = ctx.missingCogs;
        if (count > 0) {
          const ex = examples.slice(0, 3).join(", ");
          out.push({ kind: rule.kind, message: `${count} variant${count === 1 ? "" : "s"} sold without a unit cost${ex ? ` (${ex})` : ""}.` });
        }
        break;
      }
    }
  }
  return out;
}

/**
 * Whether the scheduled digest for yesterday should go out now: at or after the digest
 * hour in the store's timezone, and only once per day.
 */
export function digestDue(now: Date, timeZone: string, digestHour: number, lastDigestDay: string | null): { due: boolean; day: DayKey; reason?: string } {
  const day = addDays(toDayKey(now, timeZone), -1);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (hour < digestHour) return { due: false, day, reason: `Before the digest hour (${digestHour}:00).` };
  if (lastDigestDay === day) return { due: false, day, reason: `Already sent for ${day}.` };
  return { due: true, day };
}
