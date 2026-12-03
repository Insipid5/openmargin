import { revokeApiTokenAction } from "@/app/api-actions";
import { ActionButton } from "@/components/action-button";
import { CreateTokenForm } from "@/components/api-forms";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { listApiTokens } from "@/lib/data";
import { requestOrigin } from "@/lib/origin";
import { currentStore } from "@/lib/stores";

export const metadata = { title: "API & MCP" };

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

const ENDPOINTS = [
  ["GET /api/v1/stores", "The stores the token can read; every other endpoint takes ?store=<id>"],
  ["GET /api/v1/summary", "Net profit and every cost line for a range, with the period before"],
  ["GET /api/v1/daily", "Daily P&L rows"],
  ["GET /api/v1/daily.csv", "Daily P&L as CSV; accepts ?token= for Google Sheets IMPORTDATA"],
  ["GET /api/v1/products", "Profit, break-even ROAS and max CPA per product and variant"],
  ["GET /api/v1/campaigns", "Campaigns, ad sets or ads (?level=) for Meta and other channels (?channel=)"],
  ["GET /api/v1/cohorts", "Customer cohorts by first-order month"],
  ["GET /api/v1/profit-change", "The profit bridge against the period before"],
  ["GET /api/v1/attribution", "Pixel attribution per channel and campaign (?model=, ?lookback=), with Meta-reported revenue next to it"],
  ["GET /api/v1/attribution/journey", "The visits before one order (?order=<id or #name>) and each model's credit"],
  ["POST /api/mcp", "MCP server (streamable HTTP): list_stores, get_profit_summary, get_daily_pnl, get_products, get_campaigns, explain_profit_change, get_attribution, get_order_journey"],
];

export default async function ApiSettingsPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [origin, tokens, store] = await Promise.all([requestOrigin(), listApiTokens(), currentStore()]);

  return (
    <>
      <PageHeader
        title="API & MCP"
        description="Read-only access to your numbers for spreadsheets, scripts and AI assistants. Tokens can read reports; they cannot change settings, connect stores or see credentials."
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader title="Tokens" description="Only a SHA-256 hash is stored. A token is shown once, when you create it. Revoke it to cut off access immediately." />
          <CreateTokenForm origin={origin} disabled={readOnly} store={{ id: store.id, name: store.name }} canScopeAll={viewer.allStores} />
          {tokens.length ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[620px] text-[13px]">
                <caption className="sr-only">API tokens</caption>
                <thead className="text-muted label">
                  <tr>
                    {["Name", "Token", "Reads", "Created", "Last used", ""].map((x) => (
                      <th key={x || "actions"} scope="col" className="px-5 py-2 text-left font-medium">
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tokens.map((t) => (
                    <tr key={t.id} className="rule-t">
                      <th scope="row" className="px-5 py-2 text-left font-medium">
                        {t.name}
                      </th>
                      <td className="px-5 py-2 font-mono text-[12px] text-fg-2">{t.prefix}…</td>
                      <td className="px-5 py-2 text-fg-2">{t.storeId === null ? "All stores" : store.name}</td>
                      <td className="px-5 py-2 text-fg-2">{dateTime.format(t.createdAt)}</td>
                      <td className="px-5 py-2 text-fg-2">{t.lastUsedAt ? dateTime.format(t.lastUsedAt) : "Never"}</td>
                      <td className="px-5 py-2 text-right">
                        {t.revokedAt ? (
                          <Badge tone="danger">Revoked</Badge>
                        ) : (
                          <ActionButton action={revokeApiTokenAction.bind(null, t.id)} variant="danger" confirmText={`Revoke "${t.name}"?`} disabled={readOnly}>
                            Revoke
                          </ActionButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>
        <Panel>
          <PanelHeader title="Endpoints" description="Send Authorization: Bearer om_… . Ranges: ?range=7|30|90 or ?from=YYYY-MM-DD&to=YYYY-MM-DD. Pick a store with ?store=<id> (default: the token's store). Full reference in docs/api.md." />
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <caption className="sr-only">API endpoints</caption>
              <tbody>
                {ENDPOINTS.map(([path, what]) => (
                  <tr key={path} className="rule-t">
                    <th scope="row" className="px-5 py-2 text-left font-mono text-[12px] font-normal whitespace-nowrap">
                      {path}
                    </th>
                    <td className="px-5 py-2 text-fg-2">{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <pre className="mx-5 my-4 overflow-x-auto rounded-[var(--radius-control)] bg-surface-2 px-4 py-3 font-mono text-[12px] leading-relaxed text-fg-2">
            {`curl -H "Authorization: Bearer $OPENMARGIN_TOKEN" "${origin}/api/v1/summary?range=30&store=${store.id}"\n\n# stdio MCP (Claude Desktop, Cursor …), from a clone of the repository:\nOPENMARGIN_URL=${origin} OPENMARGIN_TOKEN=om_… npx openmargin-mcp`}
          </pre>
        </Panel>
      </div>
    </>
  );
}
