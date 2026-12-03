"use client";

import { useActionState, useState } from "react";
import { addChannelAction, saveDigestSettingsAction } from "@/app/digest-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import type { AlertKind, ChannelKind } from "@/db/schema";

export interface RuleView {
  kind: AlertKind;
  label: string;
  describe: string;
  unit: string | null;
  enabled: boolean;
  threshold: number | null;
  defaultThreshold: number | null;
}

export function DigestSettingsForm({ enabled, hour, rules, disabled }: { enabled: boolean; hour: number; rules: RuleView[]; disabled?: boolean }) {
  const [state, action, pending] = useActionState(saveDigestSettingsAction, {});
  return (
    <form action={action} className="grid gap-4 px-5 py-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" name="digestEnabled" defaultChecked={enabled} disabled={disabled} className="size-4 accent-[var(--profit)]" />
          Send the daily digest
        </label>
        <Field label="Send at or after (hour, store time)" htmlFor="digestHour" className="w-56">
          <Input id="digestHour" name="digestHour" type="number" min={0} max={23} defaultValue={hour} disabled={disabled} />
        </Field>
      </div>
      <table className="w-full text-[13px]">
        <caption className="sr-only">Alert rules</caption>
        <thead className="text-muted label">
          <tr>
            <th scope="col" className="py-1.5 text-left font-medium">
              Alert
            </th>
            <th scope="col" className="py-1.5 text-left font-medium">
              Threshold
            </th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.kind} className="rule-t align-top">
              <th scope="row" className="py-2 pr-4 text-left font-normal">
                <label className="flex items-start gap-2">
                  <input type="checkbox" name={`enabled[${r.kind}]`} defaultChecked={r.enabled} disabled={disabled} className="mt-0.5 size-4 accent-[var(--profit)]" />
                  <span>
                    <span className="font-medium">{r.label}</span>
                    <span className="block text-xs text-muted">{r.describe}</span>
                  </span>
                </label>
              </th>
              <td className="w-48 py-2">
                {r.unit ? (
                  <Input
                    aria-label={`${r.label} threshold (${r.unit})`}
                    name={`threshold[${r.kind}]`}
                    type="number"
                    step="any"
                    placeholder={r.defaultThreshold === null ? "" : String(r.defaultThreshold)}
                    defaultValue={r.threshold ?? undefined}
                    disabled={disabled}
                    className="h-8"
                  />
                ) : (
                  <span className="text-xs text-muted">No threshold</span>
                )}
                {r.unit ? <span className="mt-1 block text-xs text-muted">{r.unit === "money" ? "store currency" : r.unit}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Saving…" : "Save digest and alerts"}
        </Button>
      </div>
    </form>
  );
}

export function AddChannelForm({ disabled, emailReady }: { disabled?: boolean; emailReady: boolean }) {
  const [state, action, pending] = useActionState(addChannelAction, {});
  const [kind, setKind] = useState<ChannelKind>("slack");
  return (
    <form action={action} className="grid gap-3 px-5 py-4">
      <Field label="Channel" htmlFor="channel-kind" className="max-w-56">
        <Select id="channel-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as ChannelKind)} disabled={disabled}>
          <option value="slack">Slack incoming webhook</option>
          <option value="discord">Discord webhook</option>
          <option value="telegram">Telegram bot</option>
          <option value="email">Email</option>
        </Select>
      </Field>
      {kind === "slack" || kind === "discord" ? (
        <Field label="Webhook URL" htmlFor="channel-url" hint="Stored encrypted. Only the last characters are shown afterwards.">
          <Input
            id="channel-url"
            name="url"
            type="password"
            autoComplete="off"
            required
            disabled={disabled}
            placeholder={kind === "slack" ? "https://hooks.slack.com/services/…" : "https://discord.com/api/webhooks/…"}
          />
        </Field>
      ) : null}
      {kind === "telegram" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bot token" htmlFor="channel-bot" hint="From @BotFather. Stored encrypted.">
            <Input id="channel-bot" name="botToken" type="password" autoComplete="off" required disabled={disabled} placeholder="123456789:AA…" />
          </Field>
          <Field label="Chat ID" htmlFor="channel-chat" hint="Your user ID, a group ID (-100…) or @channel.">
            <Input id="channel-chat" name="chatId" autoComplete="off" required disabled={disabled} />
          </Field>
        </div>
      ) : null}
      {kind === "email" ? (
        <Field
          label="Send to"
          htmlFor="channel-to"
          hint={emailReady ? "Up to ten addresses, separated by commas." : "Set RESEND_API_KEY or BREVO_API_KEY (or SMTP_URL) and SMTP_FROM on the server first (docs/environment.md)."}
        >
          <Input id="channel-to" name="to" autoComplete="off" required disabled={disabled} placeholder="you@example.com" />
        </Field>
      ) : null}
      <div className="flex items-center justify-end gap-3">
        <FormMessage state={state} />
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Checking…" : "Add channel"}
        </Button>
      </div>
    </form>
  );
}
