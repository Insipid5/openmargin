import type { ReactNode } from "react";
import { StepList } from "@/components/ui/steps";
import { REQUIRED_SHOPIFY_SCOPES } from "@/lib/shopify/parse";

export const SHOPIFY_SCOPES = REQUIRED_SHOPIFY_SCOPES;
export const META_SCOPES = ["ads_read"] as const;

function Scopes({ scopes }: { scopes: readonly string[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {scopes.map((s) => (
        <code key={s} className="rounded-md border border-border bg-surface-2 px-1.5 py-px font-mono text-[12px] text-fg">
          {s}
        </code>
      ))}
    </span>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return <StepList items={items} variant="guide" />;
}

export function ShopifyGuide() {
  return (
    <Steps
      items={[
        <>
          Open the <strong className="font-medium text-fg">Shopify Dev Dashboard</strong> (dev.shopify.com) with the account that owns the store and
          create an app.
        </>,
        <>
          On the app&rsquo;s version, select these Admin API scopes: <Scopes scopes={SHOPIFY_SCOPES} /> Under protected customer data, declare that
          the app reads customer data, so orders include their customer.
        </>,
        <>Release the version and install the app on your store. The store must belong to the same organization as the app.</>,
        <>
          Copy the <strong className="font-medium text-fg">client ID</strong> and <strong className="font-medium text-fg">client secret</strong> from
          the app&rsquo;s settings and paste them below with your <code className="font-mono text-[12px]">.myshopify.com</code> domain.
        </>,
        <>
          <strong className="font-medium text-fg">Optional, for more than 60 days of history:</strong> Shopify refuses{" "}
          <code className="font-mono text-[12px]">read_all_orders</code> until you ask for it. First request access to the{" "}
          <strong className="font-medium text-fg">Read all orders</strong> scope in the app&rsquo;s API access requests, then add{" "}
          <code className="font-mono text-[12px]">read_all_orders</code> to a new version, release it and reconnect. Everything works without it, on
          the last 60 days of orders; Connections shows a warning until it is granted.
        </>,
      ]}
    />
  );
}

export function MetaGuide() {
  return (
    <Steps
      items={[
        <>
          In <strong className="font-medium text-fg">Meta Business Settings</strong>, go to Users &rsaquo; System users and add a system user
          (Employee role is enough).
        </>,
        <>Assign your ad account to it with permission to view performance.</>,
        <>
          Click <strong className="font-medium text-fg">Generate new token</strong>, pick any app in your business, and tick this scope:{" "}
          <Scopes scopes={META_SCOPES} /> Leave the expiry at <strong className="font-medium text-fg">Never</strong>: system-user tokens
          do not expire. A token from the Graph API Explorer or from your own user expires within hours or 60 days, and the sync then
          stops with &ldquo;Meta rejected the access token&rdquo;.
        </>,
        <>
          Copy the ad account ID from Ads Manager (the number after <code className="font-mono text-[12px]">act=</code> in the URL) and paste both
          below.
        </>,
      ]}
    />
  );
}
