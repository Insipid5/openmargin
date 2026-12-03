"use client";

import { useActionState, useState } from "react";
import { connectMetaAction, connectShopifyAction, disconnectAction, type ActionState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { StepList } from "@/components/ui/steps";
import { cn } from "@/lib/utils";

export function FormMessage({ state }: { state: ActionState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-[13px]", state.error ? "text-loss" : "text-profit")}>
      {state.error ?? state.message}
    </p>
  );
}

/**
 * "Where do I find this?" under a field: exact steps with deep links, closed by default. The steps are
 * rendered only while open, so a closed helper never shows (or exposes) a list of empty numbers.
 */
export function FieldHelp({ id, steps }: { id: string; steps: React.ReactNode[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group text-xs text-muted" data-help={id} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="w-fit cursor-pointer rounded underline-offset-2 hover:text-fg hover:underline">Where do I find this?</summary>
      {open ? <StepList items={steps} className="mt-1.5 leading-relaxed text-fg-2" /> : null}
    </details>
  );
}

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline underline-offset-2">
      {children}
    </a>
  );
}

/** A saved secret: shown masked; "Change" opens an empty field (left empty, the saved one is kept). */
function SecretField(props: { id: string; name: string; label: string; saved: boolean; placeholder?: string; disabled?: boolean; help: React.ReactNode }) {
  const [changing, setChanging] = useState(!props.saved);
  return (
    <Field label={props.label} htmlFor={props.id}>
      {changing ? (
        <Input id={props.id} name={props.name} type="password" placeholder={props.placeholder} required={!props.saved} disabled={props.disabled} autoComplete="off" />
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-[var(--radius-control,8px)] border border-border bg-surface-2 px-3 py-2 text-[13px]">
          <span id={props.id} className="font-mono text-fg-2" data-saved-secret>
            •••• saved
          </span>
          <button type="button" className="text-xs font-medium underline-offset-2 hover:underline" onClick={() => setChanging(true)} disabled={props.disabled}>
            Change
          </button>
        </div>
      )}
      {props.help}
    </Field>
  );
}

const SHOPIFY_HELP = {
  shop: [
    <>
      Open your Shopify admin: <Ext href="https://admin.shopify.com/settings/domains">Settings › Domains</Ext>.
    </>,
    <>
      Copy the address that ends in <code className="font-mono">.myshopify.com</code> (not your own domain).
    </>,
  ],
  clientId: [
    <>
      Open the <Ext href="https://dev.shopify.com/dashboard">Shopify Dev Dashboard</Ext> with the account that owns the store.
    </>,
    <>Apps › your app › Settings (Credentials).</>,
    <>Copy the Client ID.</>,
  ],
  clientSecret: [
    <>
      Same page: <Ext href="https://dev.shopify.com/dashboard">Dev Dashboard</Ext> › Apps › your app › Settings (Credentials).
    </>,
    <>Next to Client secret, click Reveal (or the copy button) and paste it here.</>,
    <>
      The app version must have the scopes <code className="font-mono">read_orders</code>, <code className="font-mono">read_products</code>,{" "}
      <code className="font-mono">read_inventory</code>, <code className="font-mono">read_customers</code>, be released and installed on the store.
    </>,
  ],
  token: [
    <>
      Shopify admin › <Ext href="https://admin.shopify.com/settings/apps/development">Settings › Apps › Develop apps</Ext> › your custom app.
    </>,
    <>API credentials › Admin API access token › Reveal token once (it starts with shpat_).</>,
  ],
};

export function ShopifyForm({ disabled, saved }: { disabled?: boolean; saved?: { shop: string; method: "client" | "token"; clientId?: string } }) {
  const [state, action, pending] = useActionState(connectShopifyAction, {});
  const [method, setMethod] = useState<"client" | "token">(saved?.method ?? "client");
  const savedSecret = Boolean(saved) && saved?.method === method;
  return (
    <form action={action} className="grid gap-3" data-form="shopify">
      <input type="hidden" name="method" value={method} />
      <Field label="Shop domain" htmlFor="shop">
        <Input id="shop" name="shop" placeholder="your-store.myshopify.com" defaultValue={saved?.shop} required={!saved} disabled={disabled} autoComplete="off" />
        <FieldHelp id="shop" steps={SHOPIFY_HELP.shop} />
      </Field>
      {method === "client" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client ID" htmlFor="clientId">
            <Input id="clientId" name="clientId" defaultValue={saved?.clientId} required={!saved?.clientId} disabled={disabled} autoComplete="off" />
            <FieldHelp id="clientId" steps={SHOPIFY_HELP.clientId} />
          </Field>
          <SecretField id="clientSecret" name="clientSecret" label="Client secret" saved={savedSecret} disabled={disabled} help={<FieldHelp id="clientSecret" steps={SHOPIFY_HELP.clientSecret} />} />
        </div>
      ) : (
        <SecretField
          id="token"
          name="token"
          label="Admin API access token"
          placeholder="shpat_…"
          saved={savedSecret}
          disabled={disabled}
          help={<FieldHelp id="token" steps={SHOPIFY_HELP.token} />}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className="rounded text-xs text-muted underline-offset-2 hover:text-fg hover:underline"
          onClick={() => setMethod((m) => (m === "client" ? "token" : "client"))}
        >
          {method === "client" ? "I have an Admin API access token instead" : "Use a Dev Dashboard client ID and secret"}
        </button>
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Checking credentials…" : saved ? "Reconnect Shopify" : "Connect Shopify"}
        </Button>
      </div>
      {saved ? <p className="text-xs text-muted">Reconnect checks the saved credentials again (scopes, currency, time zone) and keeps the sync position. Change only what is new.</p> : null}
      <FormMessage state={state} />
    </form>
  );
}

const META_HELP = {
  account: [
    <>
      Open <Ext href="https://adsmanager.facebook.com/adsmanager/manage/campaigns">Ads Manager</Ext>.
    </>,
    <>
      The number after <code className="font-mono">act=</code> in the address bar is the ID; paste it as <code className="font-mono">act_1234567890</code> or just the digits.
    </>,
    <>
      Or <Ext href="https://business.facebook.com/latest/settings/ad_accounts">Business settings › Accounts › Ad accounts</Ext>, under the account&rsquo;s name.
    </>,
  ],
  token: [
    <>
      Lasting token (recommended): <Ext href="https://business.facebook.com/latest/settings/system_users">Business settings › Users › System users</Ext> › add a system user, assign your ad account (view performance) › Generate new token › pick your app › tick <code className="font-mono">ads_read</code> › Generate. It does not expire.
    </>,
    <>
      Quick test: <Ext href="https://developers.facebook.com/tools/explorer/">Graph API Explorer</Ext> › choose your app under Meta App › Add a permission › <code className="font-mono">ads_read</code> › Generate Access Token. This one expires after about an hour.
    </>,
  ],
};

export function MetaForm({ disabled, saved }: { disabled?: boolean; saved?: { account: string } }) {
  const [state, action, pending] = useActionState(connectMetaAction, {});
  return (
    <form action={action} className="grid gap-3" data-form="meta">
      <Field label="Ad account ID" htmlFor="account">
        <Input id="account" name="account" placeholder="act_1234567890" defaultValue={saved?.account} required={!saved} disabled={disabled} autoComplete="off" />
        <FieldHelp id="account" steps={META_HELP.account} />
      </Field>
      <SecretField id="meta-token" name="token" label="Access token" placeholder="EAAB…" saved={Boolean(saved)} disabled={disabled} help={<FieldHelp id="meta-token" steps={META_HELP.token} />} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Checking token…" : saved ? "Reconnect Meta" : "Connect Meta"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DisconnectButton({ provider, disabled }: { provider: "shopify" | "meta"; disabled?: boolean }) {
  const [state, setState] = useState<ActionState>({});
  const [pending, setPending] = useState(false);
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        variant="danger"
        size="sm"
        disabled={disabled || pending}
        onClick={async () => {
          if (!confirm("Disconnect? Synced data stays; the token is deleted.")) return;
          setPending(true);
          setState(await disconnectAction(provider));
          setPending(false);
        }}
      >
        Disconnect
      </Button>
      <FormMessage state={state} />
    </div>
  );
}
