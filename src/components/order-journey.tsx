import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { CHANNEL_NAMES } from "@/lib/attribution/channels";
import { MODEL_NAMES, MODELS } from "@/lib/attribution/models";
import type { Journey } from "@/lib/attribution/report";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const EVENT_WORDS: Record<string, [string, string]> = {
  page_viewed: ["page", "pages"],
  product_viewed: ["product view", "product views"],
  product_added_to_cart: ["add to cart", "adds to cart"],
  checkout_started: ["checkout started", "checkouts started"],
  checkout_completed: ["order placed", "orders placed"],
};

const PAID = new Set(["meta", "google", "tiktok", "bing", "pinterest", "paid_other"]);

function summary(events: { name: string }[]): string {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
  return Object.keys(EVENT_WORDS)
    .filter((k) => counts.has(k))
    .map((k) => {
      const n = counts.get(k)!;
      return `${n} ${EVENT_WORDS[k]![n === 1 ? 0 : 1]}`;
    })
    .join(" · ");
}

/** The pixel's view of one order: its sessions as a timeline and the credit each model gives them. */
export function OrderJourney({ journey, lookbackDays, currency, timezone }: { journey: Journey | null; lookbackDays: number; currency: string; timezone: string }) {
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: timezone });
  if (!journey) {
    return (
      <Panel data-testid="order-journey">
        <PanelHeader title="Customer journey" description="From the OpenMargin pixel." />
        <p className="border-t border-border px-5 py-4 text-[13px] text-fg-2">
          The pixel did not see this order being placed: it came before the pixel was installed, the buyer declined analytics or marketing cookies or blocks trackers,
          or the order was not placed in the online store.{" "}
          <Link href="/attribution/pixel" className="font-medium text-profit hover:underline">
            Pixel setup
          </Link>
        </p>
      </Panel>
    );
  }
  const tps = journey.touchpoints;
  const days = Math.max(0, Math.round((journey.conversionAt - tps[0]!.start) / 86_400_000));
  return (
    <Panel data-testid="order-journey">
      <PanelHeader
        title="Customer journey"
        description={`${tps.length} visit${tps.length === 1 ? "" : "s"} over ${days === 0 ? "less than a day" : `${days} day${days === 1 ? "" : "s"}`} before this order, within the ${lookbackDays}-day lookback. From the OpenMargin pixel.`}
        actions={
          <Link href="/attribution" className="text-[13px] font-medium text-profit hover:underline">
            Attribution
          </Link>
        }
      />
      <ol className="border-t border-border px-5 py-4" aria-label="Visits before the order">
        {tps.map((t, i) => {
          const last = i === tps.length - 1;
          return (
            <li key={`${t.start}-${i}`} className="relative grid grid-cols-[18px_1fr] gap-x-3 pb-4 last:pb-0">
              <span aria-hidden className="relative flex justify-center">
                <span className={cn("mt-1.5 size-2.5 rounded-full ring-4 ring-surface", PAID.has(t.channel) ? "bg-profit" : "bg-muted", last && "bg-fg")} />
                {!last ? <span className="absolute top-4 bottom-[-6px] w-px bg-border" /> : null}
              </span>
              <div className="min-w-0 text-[13px]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-muted num">{fmt.format(new Date(t.start))}</span>
                  <Badge tone={PAID.has(t.channel) ? "success" : "neutral"}>{CHANNEL_NAMES[t.channel]}</Badge>
                  {t.utmCampaign ? <span className="truncate font-medium text-fg">{t.utmCampaign}</span> : null}
                </div>
                <p className="mt-0.5 truncate text-fg-2">
                  {[t.utmSource && `${t.utmSource}${t.utmMedium ? ` / ${t.utmMedium}` : ""}`, t.referrerHost && `from ${t.referrerHost}`, t.clickId && `${t.clickId} click`, t.landingPath && `landed on ${t.landingPath}`]
                    .filter(Boolean)
                    .join(" · ") || "No referrer or tags (direct)"}
                </p>
                <p className="text-xs text-muted">{summary(t.events)}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="overflow-x-auto border-t border-border">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <caption className="sr-only">Revenue credit per visit under each attribution model</caption>
          <thead className="text-muted label">
            <tr>
              <th scope="col" className="px-5 py-2 text-left font-medium">
                Credit
              </th>
              {MODELS.map((m) => (
                <th key={m} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
                  {MODEL_NAMES[m].replace(" (40/20/40)", "").replace(" click", "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tps.map((t, i) => (
              <tr key={`${t.start}-${i}`} className="rule-t">
                <th scope="row" className="px-5 py-2 text-left font-normal whitespace-nowrap">
                  {i + 1}. {CHANNEL_NAMES[t.channel]}
                </th>
                {MODELS.map((m) => (
                  <td key={m} className="px-3 py-2 text-right num">
                    {money(journey.revenueCents[m][i]! / 100, currency, { cents: true })}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
