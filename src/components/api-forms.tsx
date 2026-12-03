"use client";

import { useActionState, useState } from "react";
import { createApiTokenAction, explainProfitChangeAction, saveLlmSettingsAction } from "@/app/api-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

const pre = "overflow-x-auto rounded-lg bg-surface-2 px-4 py-3 font-mono text-[12px] leading-relaxed whitespace-pre text-fg-2";

/** Creates a token and shows it once, with ready-to-paste MCP and Google Sheets snippets. */
export function CreateTokenForm({
  origin,
  disabled,
  store,
  canScopeAll = false,
}: {
  origin: string;
  disabled?: boolean;
  store: { id: number; name: string };
  canScopeAll?: boolean;
}) {
  const [state, action, pending] = useActionState(createApiTokenAction, {});
  return (
    <div className="grid gap-3 px-5 py-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <Field label="Token name" htmlFor="token-name" className="min-w-60 flex-1">
          <Input id="token-name" name="name" placeholder="Claude Desktop" required maxLength={80} disabled={disabled} />
        </Field>
        <Field label="Can read" htmlFor="token-scope" className="min-w-48">
          <Select id="token-scope" name="scope" defaultValue="store" disabled={disabled || !canScopeAll}>
            <option value="store">{store.name} only</option>
            {canScopeAll ? <option value="all">Every store you can see</option> : null}
          </Select>
        </Field>
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Creating…" : "Create read-only token"}
        </Button>
      </form>
      <FormMessage state={state} />
      {state.token ? (
        <div className="grid gap-2" data-testid="new-token">
          <Field label="Your new token" htmlFor="new-token">
            <Input id="new-token" readOnly value={state.token} className="font-mono" onFocus={(e) => e.currentTarget.select()} />
          </Field>
          <p className="text-xs text-muted">Google Sheets (paste into a cell):</p>
          <pre className={pre}>{`=IMPORTDATA("${origin}/api/v1/daily.csv?range=30&token=${state.token}&store=${store.id}")`}</pre>
          <p className="text-xs text-muted">Claude Desktop, Cursor or any stdio MCP client:</p>
          <pre className={pre}>
            {JSON.stringify(
              {
                mcpServers: {
                  openmargin: { command: "node", args: ["/path/to/openmargin/bin/openmargin-mcp.mjs"], env: { OPENMARGIN_URL: origin, OPENMARGIN_TOKEN: state.token } },
                },
              },
              null,
              2,
            )}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function LlmSettingsForm({
  provider,
  baseUrl,
  model,
  hasKey,
  defaults,
  disabled,
}: {
  provider: string;
  baseUrl: string | null;
  model: string | null;
  hasKey: boolean;
  defaults: Record<string, { label: string; baseUrl: string; model: string; needsKey: boolean }>;
  disabled?: boolean;
}) {
  const [state, action, pending] = useActionState(saveLlmSettingsAction, {});
  const [p, setP] = useState(provider);
  const d = defaults[p];
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Summary provider" htmlFor="llm-provider">
          <Select id="llm-provider" name="provider" value={p} onChange={(e) => setP(e.target.value)} disabled={disabled}>
            <option value="off">Off (default)</option>
            {Object.entries(defaults).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        {d ? (
          <>
            <Field label="Base URL" htmlFor="llm-url">
              <Input id="llm-url" name="baseUrl" defaultValue={p === provider ? (baseUrl ?? "") : ""} placeholder={d.baseUrl} disabled={disabled} />
            </Field>
            <Field label="Model" htmlFor="llm-model">
              <Input id="llm-model" name="model" defaultValue={p === provider ? (model ?? "") : ""} placeholder={d.model} disabled={disabled} />
            </Field>
            {d.needsKey ? (
              <Field label="API key" htmlFor="llm-key" hint={hasKey && p === provider ? "A key is saved. Leave blank to keep it." : "Stored encrypted with APP_SECRET."}>
                <Input id="llm-key" name="apiKey" type="password" autoComplete="off" disabled={disabled} />
              </Field>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save provider"}
        </Button>
      </div>
    </form>
  );
}

export function ExplainButton({ range, enabled }: { range: Record<string, string>; enabled: boolean }) {
  const [state, action, pending] = useActionState(explainProfitChangeAction, {});
  return (
    <form action={action} className="grid gap-2 px-5 py-4">
      {Object.entries(range).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="outline" disabled={!enabled || pending}>
          {pending ? "Asking the model…" : "Explain in plain language"}
        </Button>
        {!enabled ? <span className="text-xs text-muted">Pick a summary provider below to turn this on.</span> : null}
      </div>
      {state.error ? <FormMessage state={state} /> : null}
      {state.summary ? (
        <div className="rounded-lg border border-border bg-surface-2 px-4 py-3 text-[13px]" data-testid="llm-summary">
          <p className="mb-1 text-xs font-medium text-muted">{state.label}</p>
          <p>{state.summary}</p>
        </div>
      ) : null}
    </form>
  );
}
