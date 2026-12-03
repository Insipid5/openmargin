import { ExplainButton, LlmSettingsForm } from "@/components/api-forms";
import { DateRangePicker } from "@/components/shell/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { profitChange } from "@/lib/api/service";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, requireStoreData } from "@/lib/data";
import { integer, money } from "@/lib/format";
import { LLM_DEFAULTS } from "@/lib/llm";
import { daysBetween } from "@/lib/metrics";
import { rangeFromParams, type SearchParams } from "@/lib/range";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Why profit changed" };

export default async function ProfitChangePage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await requireViewer();
  await requireStoreData();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const range = await rangeFromParams(searchParams);
  const [settings, change, { ProfitBridge }] = await Promise.all([
    getSettings(),
    profitChange({ from: range.from, to: range.to, days: daysBetween(range.from, range.to) }),
    themeSlots(),
  ]);
  const c = settings.currency;
  const { bridge } = change;
  const rangeQuery: Record<string, string> = range.preset ? { range: String(range.preset) } : { from: range.from, to: range.to };
  const figure = (key: string, v: number) => (key === "volume" ? `${integer(v)} orders` : money(v, c, { cents: key === "aov" }));

  return (
    <>
      <PageHeader
        title="Why profit changed"
        description={`Net profit for ${range.from} to ${range.to} against ${change.previousRange.from} to ${change.previousRange.to}, split into what moved it. The effects add up exactly to the change.`}
        actions={<DateRangePicker from={range.from} to={range.to} preset={range.preset} today={range.today} />}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        <ProfitBridge
          currency={c}
          from={range.from}
          to={range.to}
          previousFrom={change.previousRange.from}
          previousTo={change.previousRange.to}
          before={bridge.previous.netProfit}
          after={bridge.current.netProfit}
          change={bridge.change}
          steps={bridge.steps.map((s) => ({ ...s, previousText: figure(s.key, s.previous), currentText: figure(s.key, s.current) }))}
        />
        <div className="grid min-w-0 gap-4">
        <Panel>
          <PanelHeader title="In short" />
          <p className="px-5 text-[14px] leading-relaxed text-fg">{change.explanation}</p>
          <p className="mt-4 px-5 pt-3 pb-4 text-[12.5px] leading-relaxed text-muted rule-t">
            Orders (volume) = change in orders × revenue per order before. Revenue per order = the rest of the change in sales before refunds (net revenue + refunds, without tax).
            Every cost line is its own change, with the sign flipped. Computed in cents, so the rows add up exactly.
          </p>
        </Panel>
        <Panel>
          <PanelHeader
            title="Plain-language summary"
            description="Optional. Sends only the totals in the table above (no orders, customers or product names) to the model you choose. Off by default."
          />
          <ExplainButton range={rangeQuery} enabled={demo || settings.llmProvider !== "off"} />
          <div className="border-t border-border">
            <LlmSettingsForm
              provider={settings.llmProvider}
              baseUrl={settings.llmBaseUrl}
              model={settings.llmModel}
              hasKey={Boolean(settings.llmEncryptedKey)}
              defaults={LLM_DEFAULTS}
              disabled={readOnly}
            />
          </div>
        </Panel>
        </div>
      </div>
    </>
  );
}
