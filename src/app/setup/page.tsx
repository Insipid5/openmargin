import { AlertTriangle, CheckCircle2, Circle, CircleDashed, XCircle } from "lucide-react";
import Link from "next/link";
import { brand } from "@/config/brand";
import { finishSetupAction, skipSetupStepAction } from "@/app/switch-actions";
import { ActionButton } from "@/components/action-button";
import { MetaForm, ShopifyForm } from "@/components/connect-forms";
import { MetaGuide, ShopifyGuide } from "@/components/connect-guide";
import { ConnectGuideToggle } from "@/components/connect-guide-toggle";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { StoreBasicsForm } from "@/components/setup-forms";
import { Logo } from "@/components/shell/logo";
import { GoalForm } from "@/components/today-forms";
import { ThemeQuickSwitch } from "@/components/theme/theme-switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isDemo, requireViewer } from "@/lib/auth";
import { hasStoreData, savedCredentials, type SavedCredentials } from "@/lib/data";
import { param, type SearchParams } from "@/lib/range";
import { SETUP_STEPS, type Check, type SetupStep, type SetupStepId } from "@/lib/setup/checks";
import { loadSetup, runLiveChecks } from "@/lib/setup/data";
import { cn } from "@/lib/utils";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

const STATUS_ICON = {
  pass: <CheckCircle2 className="size-4 text-profit" aria-label="Passed" />,
  warn: <AlertTriangle className="size-4 text-warn" aria-label="Warning" />,
  fail: <XCircle className="size-4 text-loss" aria-label="Problem" />,
  todo: <Circle className="size-4 text-muted" aria-label="To do" />,
} as const;

const STEP_BADGE: Record<SetupStep["status"], { tone: "success" | "danger" | "warning" | "neutral"; label: string }> = {
  done: { tone: "success", label: "Done" },
  attention: { tone: "danger", label: "Needs a fix" },
  todo: { tone: "neutral", label: "To do" },
  skipped: { tone: "neutral", label: "Skipped" },
};

export default async function SetupPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const q = await searchParams;
  // "Check again" asks Shopify and Meta now (read-only calls), only when asked for.
  const live = param(q, "live") === "1" && !readOnly ? await runLiveChecks() : {};
  const [{ input, steps, score, minutesLeft, next }, { WelcomeHero }, saved, hasData] = await Promise.all([
    loadSetup(live),
    themeSlots(),
    demo ? ({} as SavedCredentials) : savedCredentials(),
    hasStoreData(),
  ]);
  const asked = param(q, "step");
  const current: SetupStepId = (SETUP_STEPS as readonly string[]).includes(asked ?? "") ? (asked as SetupStepId) : (next ?? "digest");
  const step = steps.find((s) => s.id === current)!;
  const index = SETUP_STEPS.indexOf(current);
  const prev = SETUP_STEPS[index - 1];
  const after = SETUP_STEPS[index + 1];
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;

  return (
    <div className="min-h-dvh">
      <div className="bg-[var(--nav-bg)] text-[var(--nav-fg)]">
        <header className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-6 pt-6">
          <Logo />
          <div className="flex items-center gap-4">
            {hasData || demo ? (
              <Link href="/" className="hidden text-[13px] text-[var(--nav-muted)] hover:text-[var(--nav-fg)] sm:inline">
                Back to the dashboard
              </Link>
            ) : null}
            <div className="w-[190px]">
              <ThemeQuickSwitch />
            </div>
          </div>
        </header>
        <WelcomeHero
          title="Set up in about 15 minutes."
          intro={
            <p>
              Six steps from an empty install to a profit number you can check against Shopify. Each step is checked live and says what to fix. Your progress is
              saved, so you can stop and come back. {brand.name} only reads from Shopify and Meta; it changes nothing there.
            </p>
          }
        />
      </div>

      <main className="mx-auto max-w-[1120px] px-4 pt-8 pb-20 sm:px-6">
        <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
        <section aria-label="Progress" className="panel mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4" data-testid="setup-progress">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-muted">Setup score</p>
            <p className="text-[30px] leading-none font-semibold num" data-testid="setup-score">
              {score}%
            </p>
          </div>
          <div className="min-w-[min(100%,260px)] flex-[2]">
            <div
              className="h-2 overflow-hidden rounded-full bg-surface-2"
              role="progressbar"
              aria-valuenow={score}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Setup score"
            >
              <div className="h-full rounded-full bg-profit" style={{ width: `${score}%` }} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">
              {done} of {steps.length} steps done or skipped{minutesLeft ? ` · about ${minutesLeft} min left` : " · all set"}
            </p>
          </div>
          <Link href={`/setup?step=${current}&live=1`} className="text-[13px] font-medium text-profit hover:underline" data-testid="check-again">
            Check again
          </Link>
        </section>

        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <nav aria-label="Setup steps">
            <ol className="grid gap-1.5">
              {steps.map((s, i) => {
                const b = STEP_BADGE[s.status];
                return (
                  <li key={s.id}>
                    <Link
                      href={`/setup?step=${s.id}`}
                      aria-current={s.id === current ? "step" : undefined}
                      data-step={s.id}
                      data-status={s.status}
                      className={cn(
                        "flex items-center gap-3 rounded-[var(--radius-control)] border border-transparent px-3 py-2 text-[13.5px] hover:bg-surface-2",
                        s.id === current && "border-border bg-surface font-semibold",
                      )}
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold num">
                        {s.status === "done" ? (
                          <CheckCircle2 className="size-4 text-profit" aria-hidden />
                        ) : s.status === "skipped" ? (
                          <CircleDashed className="size-4 text-muted" aria-hidden />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{s.title}</span>
                      <Badge tone={b.tone}>{b.label}</Badge>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>

          <section aria-labelledby="step-title" className="panel min-w-0 p-5 sm:p-6" data-current-step={current}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[12.5px] text-muted">
                  Step {index + 1} of {SETUP_STEPS.length} · about {step.minutes} min{step.optional ? " · optional" : ""}
                </p>
                <h2 id="step-title" className="mt-0.5 text-[20px] font-semibold tracking-[-0.015em]">
                  {step.title}
                </h2>
              </div>
              <Badge tone={STEP_BADGE[step.status].tone}>{STEP_BADGE[step.status].label}</Badge>
            </div>

            <ul className="mt-4 grid gap-2" aria-label="Checks">
              {step.checks.map((c) => (
                <CheckRow key={c.id} check={c} />
              ))}
            </ul>

            <div className="mt-6 grid gap-5">
              {current === "store" ? (
                <>
                  <p className="text-[13px] text-fg-2">
                    Store: <strong className="font-semibold text-fg">{input.store.name}</strong>. Rename it under{" "}
                    <Link href="/stores" className="underline underline-offset-2">
                      Stores &amp; currency
                    </Link>
                    . Connecting Shopify sets the currency and time zone from the shop.
                  </p>
                  <StoreBasicsForm currency={input.store.currency} timezone={input.store.timezone} disabled={readOnly} />
                </>
              ) : null}
              {current === "shopify" ? (
                <ConnectGuideToggle
                  label={input.shopify.connected ? "Reconnect or change the Shopify credentials" : "How to connect Shopify"}
                  defaultOpen={!input.shopify.connected}
                  draftForm="shopify"
                >
                  <div className="grid gap-5 pt-3">
                    <ShopifyGuide />
                    <ShopifyForm disabled={readOnly} saved={saved.shopify} />
                  </div>
                </ConnectGuideToggle>
              ) : null}
              {current === "costs" ? (
                <div className="grid gap-2 text-[13px] text-fg-2">
                  <p>Products without a cost use the default of {input.costs.defaultCogsPercent}% of their price. Bring the real costs in one go:</p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="primary" size="sm">
                      <Link href="/import?target=cogs">Import costs from a file</Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/cogs">COGS ledger</Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/settings">Shipping and fees</Link>
                    </Button>
                  </div>
                  <p className="text-xs text-muted">
                    The import reads Shopify&rsquo;s product export (Cost per item) and the cost files of Triple Whale, Lifetimely, BeProfit and TrueProfit.
                  </p>
                </div>
              ) : null}
              {current === "meta" ? (
                <ConnectGuideToggle
                  label={input.meta.connected ? "Reconnect or change the Meta token" : "How to connect Meta Ads"}
                  defaultOpen={!input.meta.connected}
                  draftForm="meta"
                >
                  <div className="grid gap-5 pt-3">
                    <MetaGuide />
                    <MetaForm disabled={readOnly} saved={saved.meta} />
                  </div>
                </ConnectGuideToggle>
              ) : null}
              {current === "meta" ? (
                <p className="text-[13px] text-fg-2">
                  Google or TikTok too? Spend arrives through a script you paste into Google Ads, or a report file:{" "}
                  <Link href="/ad-spend" className="underline underline-offset-2">
                    Other ad spend
                  </Link>
                  .
                </p>
              ) : null}
              {current === "pixel" ? (
                <p className="text-[13px] text-fg-2">
                  The pixel is a snippet you paste into Shopify (Settings › Customer events › Add custom pixel). It records visits and their ad clicks, so
                  orders can be credited to channels and campaigns.{" "}
                  <Link href="/attribution/pixel" className="font-medium text-profit underline underline-offset-2">
                    Get your snippet
                  </Link>
                </p>
              ) : null}
              {current === "digest" ? (
                <>
                  <p className="text-[13px] text-fg-2">
                    Yesterday&rsquo;s receipt every morning by email, Slack, Discord or Telegram.{" "}
                    <Link href="/digest" className="font-medium text-profit underline underline-offset-2">
                      Add a channel and switch the digest on
                    </Link>
                    .
                  </p>
                  <div className="-mx-5 border-t border-border pt-4">
                    <GoalForm goal={input.digest.goal} currency={input.store.currency} disabled={readOnly} />
                  </div>
                </>
              ) : null}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div>
                {prev ? (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/setup?step=${prev}`}>Back</Link>
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {step.optional ? (
                  <ActionButton action={skipSetupStepAction.bind(null, step.id, step.status !== "skipped")} variant="ghost" disabled={readOnly}>
                    {step.status === "skipped" ? "Do this step after all" : "Skip this step"}
                  </ActionButton>
                ) : null}
                {after ? (
                  <Button asChild variant="primary" size="sm">
                    <Link href={`/setup?step=${after}`}>Next: {steps[index + 1]!.title}</Link>
                  </Button>
                ) : (
                  <ActionButton action={finishSetupAction} variant="primary" disabled={readOnly || !hasData}>
                    {hasData ? "Your number is ready: open Today" : "Finish once orders have synced"}
                  </ActionButton>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function CheckRow({ check }: { check: Check }) {
  const external = check.href?.startsWith("http");
  return (
    <li className="flex items-start gap-3 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]" data-check={check.id} data-status={check.status}>
      <span className="mt-0.5 shrink-0">{STATUS_ICON[check.status]}</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-fg">{check.label}</p>
        <p className="mt-0.5 break-words text-fg-2">{check.detail}</p>
        {check.fix ? (
          <p className="mt-1 text-fg-2">
            <span className="font-medium text-fg">What to do: </span>
            {check.fix}{" "}
            {check.href ? (
              external ? (
                <a href={check.href} target="_blank" rel="noopener noreferrer" className="font-medium text-profit underline underline-offset-2">
                  Open
                </a>
              ) : (
                <Link href={check.href} className="font-medium text-profit underline underline-offset-2">
                  Open
                </Link>
              )
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}
