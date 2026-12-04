import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { UnmatchedReport } from "@/lib/cost-rules-data";
import { orderPath } from "@/lib/order-path";

const KIND: Record<string, string> = { shipping: "Shipping", packaging: "Packaging", pick: "Pick fee", gateway: "Payment fee", channel: "Channel fee" };

/** Data health: orders that no cost rule matched (they fell back to the simple settings) and orders missing the details rules need. */
export function CostRuleHealth({ report }: { report: UnmatchedReport }) {
  const issues = report.byKind.length + (report.usesWeight && report.missingWeight ? 1 : 0) + (report.usesCountry && report.missingCountry ? 1 : 0);
  return (
    <Panel aria-labelledby="cost-rule-health" data-cost-rule-health>
      <PanelHeader
        title={<span id="cost-rule-health">Cost rules</span>}
        description="Orders where rules of a kind exist but none matched. They use the simple costs from Costs & settings instead of zero, and are listed here until a rule covers them."
        actions={
          <Link href="/costs" className="text-[13px] font-medium text-profit hover:underline">
            Cost rules
          </Link>
        }
      />
      <ul className="grid gap-1.5 px-5 pb-4 text-[13px]">
        {issues === 0 ? (
          <li className="flex items-center gap-2">
            <Badge tone="success">OK</Badge>
            <span className="text-fg-2">Every order in this range matched a rule where rules exist.</span>
          </li>
        ) : null}
        {report.byKind.map((k) => (
          <li key={k.kind} className="flex flex-wrap items-baseline gap-2">
            <Badge tone="warning">{KIND[k.kind] ?? k.kind}</Badge>
            <span>
              {k.count} order{k.count === 1 ? "" : "s"} matched no rule:{" "}
              {k.samples.map((x, i) => (
                <span key={x.id}>
                  {i ? ", " : ""}
                  <Link href={orderPath(x.id)} className="underline underline-offset-2">
                    {x.name}
                  </Link>{" "}
                  <span className="text-muted">({[x.country ?? "no country", x.weightGrams === null ? "no weight" : `${(x.weightGrams / 1000).toFixed(2)} kg`, x.method ?? "no method"].join(", ")})</span>
                </span>
              ))}
            </span>
          </li>
        ))}
        {report.usesWeight && report.missingWeight ? (
          <li className="text-warn">{report.missingWeight} orders have no weight, so weight bands cannot match them. Re-read order details on Cost rules.</li>
        ) : null}
        {report.usesCountry && report.missingCountry ? <li className="text-warn">{report.missingCountry} orders have no ship-to country, so country rules cannot match them.</li> : null}
      </ul>
    </Panel>
  );
}
