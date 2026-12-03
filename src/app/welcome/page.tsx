import Link from "next/link";
import { brand } from "@/config/brand";
import { MetaForm, ShopifyForm } from "@/components/connect-forms";
import { MetaGuide, ShopifyGuide } from "@/components/connect-guide";
import { ConnectGuideToggle } from "@/components/connect-guide-toggle";
import { Logo } from "@/components/shell/logo";
import { ThemeQuickSwitch } from "@/components/theme/theme-switch";
import { themeSlots } from "@/themes/slots";
import { Button } from "@/components/ui/button";
import { isDemo, requireViewer } from "@/lib/auth";
import { listConnections } from "@/lib/data";

export const metadata = { title: "Get started" };
export const dynamic = "force-dynamic";

export default async function WelcomePage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [connected, { WelcomeHero }] = await Promise.all([demo ? [] : listConnections(), themeSlots()]);

  return (
    <div className="min-h-dvh">
      <div className="bg-[var(--nav-bg)] text-[var(--nav-fg)]">
        <header className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-6 pt-6">
          <Logo />
          <div className="w-[190px]">
            <ThemeQuickSwitch />
          </div>
        </header>
        <WelcomeHero
          title="See what your store keeps after every cost."
          intro={
            <p>
              {brand.name} pulls orders from Shopify and (optionally) spend from Meta, subtracts product costs, shipping, payment fees and overheads, and shows the profit
              that is left, day by day. It runs on your server with your own API keys.
            </p>
          }
        />
      </div>

      <main className="mx-auto max-w-[1120px] px-6 pt-10 pb-20">
        {connected.length ? (
          <div role="status" className="panel mb-2 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]">
            <p className="text-fg-2">
              {connected.map((c) => (c.provider === "shopify" ? "Shopify" : "Meta Ads")).join(" and ")} connected. The first sync is running; large
              stores can take a few minutes.
            </p>
            <div className="flex gap-3">
              <Link href="/sync" className="rounded font-medium text-fg hover:underline">
                Sync log
              </Link>
              <Link href="/" className="rounded font-medium text-profit hover:underline">
                Open dashboard
              </Link>
            </div>
          </div>
        ) : null}

        <div className="mt-8 grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <section aria-labelledby="connect-title" className="panel p-6">
            <h2 id="connect-title" className="text-[17px] font-semibold tracking-[-0.015em]">
              Connect your store
            </h2>
            <p className="mt-1 text-[13px] text-muted">About ten minutes. Read-only access; nothing in your store or ad account changes.</p>

            <div className="mt-6 grid gap-6">
              <div className="grid gap-4">
                <h3 className="text-[14px] font-semibold">Shopify</h3>
                <ShopifyGuide />
                <ShopifyForm disabled={readOnly} />
              </div>
              <div className="border-t border-border pt-5">
                <ConnectGuideToggle label="Meta Ads (optional, add it now or later)">
                  <div className="mt-4 grid gap-4">
                    <MetaGuide />
                    <MetaForm disabled={readOnly} />
                  </div>
                </ConnectGuideToggle>
              </div>
            </div>
          </section>

          <section aria-labelledby="demo-title" className="flex flex-col self-start rounded-[var(--radius-panel)] border-[1.5px] border-dashed border-border-strong p-6">
            <h2 id="demo-title" className="text-[17px] font-semibold tracking-[-0.015em]">
              Explore the demo
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              A generated coffee-gear store with six months of orders, refunds, returning customers and Meta campaigns, one of which quietly loses
              money.
            </p>
            <div className="grid gap-3 pt-6">
              {demo ? (
                <Button asChild variant="primary" size="lg">
                  <Link href="/">Open the demo dashboard</Link>
                </Button>
              ) : (
                <p className="text-[13px] leading-relaxed text-fg-2">
                  Run it next to this install with{" "}
                  <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">npm run demo</code>. It uses its own
                  database and needs no API keys.
                </p>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
