import Link from "next/link";
import { SideBySide } from "@/components/side-by-side";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { unmatchedCostOrders } from "@/lib/cost-rules-data";
import { loadFacts, requireStoreData, storeToday, syncHealth, variantsWithoutCost } from "@/lib/data";
import { addDays, reconcileDays } from "@/lib/metrics";
import { SOURCES } from "@/lib/side-by-side/compare";
import { CHANNEL_LABEL } from "@/lib/ad-spend";

export const metadata = { title: "Side-by-side check" };

type Tone = "success" | "warning" | "danger" | "neutral";

interface Check {
  id: string;
  title: string;
  tone: Tone;
  status: string;
  detail: string;
  href: string;
  link: string;
}

/**
 * Run OpenMargin next to the tool you use today and see, check by check, whether its numbers can be
 * trusted for your store: revenue against Shopify, costs for every variant, shipping and fees, ad spend
 * and the final profit against your own records.
 */
export default async function SideBySidePage() {
  await requireViewer();
  await requireStoreData();
  const today = await storeToday();
  const range = { from: addDays(today, -30), to: addDays(today, -1) };
  const [facts, missing, unmatched, syncs] = await Promise.all([loadFacts(range), variantsWithoutCost(30), unmatchedCostOrders(range), syncHealth()]);
  const reconcile = reconcileDays(facts.orders, facts.refunds);
  const daysWithOrders = new Set(facts.orders.map((o) => o.day)).size;
  const sold = missing.filter((v) => v.units > 0);
  const shipping = unmatched.byKind.find((k) => k.kind === "shipping")?.count ?? 0;
  const gateway = unmatched.byKind.find((k) => k.kind === "gateway")?.count ?? 0;
  const failing = syncs.filter((s) => s.lastStatus === "error");
  const channels = [...new Set(facts.ads.map((a) => a.channel ?? "meta"))];

  const checks: Check[] = [
    {
      id: "revenue",
      title: "Revenue matches Shopify",
      tone: reconcile.length === 0 ? "success" : "warning",
      status: reconcile.length === 0 ? `All ${daysWithOrders} days with orders match Shopify's own totals to the cent` : `${reconcile.length} of ${daysWithOrders} days differ from Shopify's totals`,
      detail: "Net revenue + tax against Shopify's order totals minus refunds, every day of the last 30. Refunds count on the day they are issued, like Shopify's reports.",
      href: "/data-health",
      link: "See the days",
    },
    {
      id: "cogs",
      title: "Every variant has a cost",
      tone: sold.length === 0 ? "success" : "warning",
      status: sold.length === 0 ? "Every variant sold in the last 30 days has a cost" : `${sold.length} variant${sold.length === 1 ? "" : "s"} sold without a cost (default COGS % used)`,
      detail: "Each order uses the cost valid on its order day, so a cost change never rewrites old profit.",
      href: "/cogs",
      link: "COGS ledger",
    },
    {
      id: "costs",
      title: "Shipping and fees follow your rules",
      tone: shipping + gateway === 0 ? "success" : "warning",
      status: shipping + gateway === 0 ? "Every order matched a shipping and payment rule" : `${shipping} order${shipping === 1 ? "" : "s"} without a shipping rule, ${gateway} without a payment rule`,
      detail: "Each order receipt names the rule behind its shipping and fee. Compare one week with your carrier invoice and payout report, then adjust the rule.",
      href: "/costs",
      link: "Cost rules",
    },
    {
      id: "ads",
      title: "Ad spend is complete",
      tone: failing.length ? "danger" : channels.length ? "success" : "warning",
      status: failing.length
        ? `Last sync failed: ${failing.map((f) => f.provider).join(", ")}`
        : channels.length
          ? `Spend from ${channels.map((c) => CHANNEL_LABEL[c as keyof typeof CHANNEL_LABEL] ?? c).join(", ")}, synced`
          : "No ad spend yet",
      detail: "Upload the other tool's daily report below to compare spend day by day; a steady ratio means a currency difference, double means an account counted twice.",
      href: "/ad-spend",
      link: "Other ad spend",
    },
    {
      id: "profit",
      title: "Profit matches your records",
      tone: "neutral",
      status: "Upload a daily export below",
      detail: "Your current tool's P&L, Shopify's sales report or your own spreadsheet, day by day and line by line, with the likely reason for each difference.",
      href: "#compare",
      link: "Compare a file",
    },
  ];
  const passed = checks.filter((c) => c.tone === "success").length;

  return (
    <>
      <PageHeader
        title="Side-by-side check"
        description="Keep your current tool for two to four weeks and run OpenMargin next to it. These checks show, for your own store, where the numbers agree and why they differ where they don't."
      />
      <div className="grid gap-4">
        <Panel data-testid="trust-checks">
          <PanelHeader
            title={`${passed} of ${checks.length} checks pass`}
            description="Live from your synced data, last 30 days. Each check links to the page where you fix it."
          />
          <ol className="grid border-t border-border">
            {checks.map((c, i) => (
              <li key={c.id} className="rule-t grid gap-1 px-5 py-3 sm:grid-cols-[1.5rem_14rem_1fr_auto] sm:items-start sm:gap-4" data-check={c.id} data-tone={c.tone}>
                <span className="font-mono text-[13px] text-muted">{i + 1}</span>
                <span className="flex items-center gap-2 text-[13px] font-medium">
                  <StatusDot tone={c.tone} />
                  {c.title}
                </span>
                <span className="text-[13px]">
                  <span className="text-fg">{c.status}</span>
                  <span className="mt-0.5 block text-xs text-muted">{c.detail}</span>
                </span>
                <Link href={c.href} className="text-[13px] font-medium text-profit hover:underline">
                  {c.link}
                </Link>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel id="compare">
          <PanelHeader
            title="Compare with your current tool"
            description="Export daily numbers from the tool you use today and drop the CSV here. Columns are matched by name, so any daily report works; nothing is stored or imported."
          />
          <SideBySide demo={isDemo()} />
          <div className="border-t border-border px-5 py-4">
            <p className="label mb-2 text-muted">Where to export from</p>
            <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">
              {SOURCES.map((s) => (
                <li key={s.id}>
                  <Badge tone="neutral" className="mr-1.5">
                    {s.label}
                  </Badge>
                  <span className="text-fg-2">{s.howTo}</span>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>
    </>
  );
}
