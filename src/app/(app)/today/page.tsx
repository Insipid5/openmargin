import Link from "next/link";
import { setHomePageAction } from "@/app/switch-actions";
import { ActionButton } from "@/components/action-button";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { PageHeader } from "@/components/shell/page-header";
import { GoalForm } from "@/components/today-forms";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { requireStoreData, storeName } from "@/lib/data";
import { money, multiple } from "@/lib/format";
import { loadToday } from "@/lib/today-data";
import { THEMES } from "@/themes/registry";
import { currentTheme } from "@/themes/server";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Today" };

const monthLabel = (day: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

export default async function TodayPage() {
  const viewer = await requireViewer();
  await requireStoreData();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [t, store, { TodayHero }, { theme }] = await Promise.all([loadToday(), storeName(), themeSlots(), currentTheme()]);
  // Till's slip stands beside the panels like the Overview receipt; Halo and Meter run across the top.
  const side = THEMES[theme].overview.hero === "side";
  const c = t.currency;
  const y = t.yesterdaySummary;
  const m = (v: number | null) => money(v, c, { cents: false });

  return (
    <>
      <PageHeader
        title="Today"
        description="What you kept yesterday, whether the month is on pace, and the return on ads you need today."
        actions={
          <ActionButton action={setHomePageAction.bind(null, t.homePage === "today" ? "overview" : "today")} disabled={readOnly} variant="outline">
            {t.homePage === "today" ? "Start on the Overview instead" : "Make Today my start page"}
          </ActionButton>
        }
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <div className={side ? "grid items-start gap-4 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]" : "grid gap-4"}>
        <TodayHero
          store={store}
          currency={c}
          day={t.yesterday}
          lines={[
            { label: "Net revenue", value: y.netRevenue },
            { label: "Cost of goods", value: -y.cogs },
            { label: "Shipping & fulfilment", value: -y.shippingCost },
            { label: "Payment fees", value: -y.paymentFees },
            { label: "Ad spend", value: -y.adSpend },
            { label: "Fixed costs", value: -y.fixedCosts },
          ]}
          netProfit={y.netProfit}
          orders={y.orders}
          avg7={t.avg7NetProfit}
          today={{ netProfit: t.todaySummary.netProfit, orders: t.todaySummary.orders }}
          month={{
            label: monthLabel(t.today),
            goal: t.pace.goal,
            monthToDate: t.pace.monthToDate,
            progress: t.pace.progress,
            monthShare: t.pace.monthShare,
            runRate: t.pace.runRate,
            neededPerDay: t.pace.neededPerDay,
            status: t.pace.status,
            elapsedDays: t.pace.elapsedDays,
            daysInMonth: t.pace.elapsedDays + t.pace.remainingDays,
          }}
          returns={{ breakEven: t.breakEven.mer, goal: t.goalReturn?.mer ?? null, adBudget: t.adBudget }}
        />

        <div className="grid min-w-0 gap-4">
          <div className={side ? "grid gap-4" : "grid gap-4 lg:grid-cols-2"}>
            <Panel data-testid="today-issues">
              <PanelHeader
                title="Needs you"
                description={t.issues.length ? "The most urgent first. Each opens the page where it is fixed." : "Nothing needs you today."}
              />
              {t.issues.length ? (
                <ol className="grid gap-2 px-5 pb-4">
                  {t.issues.map((i, n) => (
                    <li key={`${i.kind}-${n}`} className="flex items-start gap-3 rounded-lg bg-surface-2 px-3 py-2.5 text-[13px]" data-issue={i.kind}>
                      <span aria-hidden className={`mt-1 inline-block size-2 shrink-0 rounded-full ${n === 0 ? "bg-loss" : "bg-warn"}`} />
                      <span className="min-w-0 flex-1">
                        {i.message}{" "}
                        <Link href={i.href} className="font-medium whitespace-nowrap text-profit hover:underline">
                          Open
                        </Link>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="px-5 pb-4 text-[13px] text-fg-2">Syncs are fresh, yesterday&rsquo;s ads paid for themselves and every product sold has a cost.</p>
              )}
            </Panel>

            <Panel>
              <PanelHeader
                title="Ad return you need today"
                description={`At ${m(t.adBudget)} of ad spend a day (the last 7 days' average) and ${t.contributionRate === null ? "no" : `${Math.round(t.contributionRate * 100)}%`} of revenue left after product, shipping and fees this month.`}
              />
              <dl className="grid grid-cols-2 gap-3 px-5 pb-4 text-[13px]" data-testid="today-returns">
                <div className="rounded-lg bg-surface-2 px-3 py-2.5">
                  <dt className="text-muted">Break-even MER</dt>
                  <dd className="mt-0.5 text-[22px] font-semibold num">{multiple(t.breakEven.mer)}</dd>
                  <dd className="text-xs text-muted">{t.breakEven.revenue === null ? "No margin to cover ads" : `${m(t.breakEven.revenue)} net revenue`}</dd>
                </div>
                <div className="rounded-lg bg-surface-2 px-3 py-2.5">
                  <dt className="text-muted">MER for the goal</dt>
                  <dd className="mt-0.5 text-[22px] font-semibold num">{t.goalReturn ? multiple(t.goalReturn.mer) : "—"}</dd>
                  <dd className="text-xs text-muted">{t.goalReturn?.revenue ? `${m(t.goalReturn.revenue)} net revenue` : "Set a goal below"}</dd>
                </div>
              </dl>
            </Panel>
          </div>

          <Panel>
            <PanelHeader
              title="Monthly profit goal"
              description={t.paceText ?? "Set a goal to see whether the month is on pace and how much each remaining day needs."}
            />
            <GoalForm goal={t.goal} currency={c} disabled={readOnly} />
            <p className="border-t border-border px-5 py-3 text-xs leading-relaxed text-muted">
              How it is worked out: the month so far counts the finished days (the 1st to yesterday). The forecast is that pace kept to the end of the month
              (run rate), nothing cleverer. Need per day = (goal − month so far) ÷ days left including today. MER for the goal = (need per day + ad spend +
              fixed costs per day) ÷ this month&rsquo;s share of revenue left after product, shipping and fees, ÷ ad spend. Details in{" "}
              <a href="https://github.com/Insipid5/openmargin/blob/main/docs/today.md" className="underline underline-offset-2">
                docs/today.md
              </a>
              .
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
