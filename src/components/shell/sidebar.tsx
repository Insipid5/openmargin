import { ExternalLink, LogOut } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { brand } from "@/config/brand";
import { logoutAction } from "@/app/auth-actions";
import { ThemeQuickSwitch } from "@/components/theme/theme-switch";
import { isDemo, requireViewer } from "@/lib/auth";
import { listSyncRuns, settingsFor } from "@/lib/data";
import { prefsFor } from "@/lib/prefs";
import { currentStoreId, visibleStores } from "@/lib/stores";
import { isMetaTokenError } from "@/lib/meta/client";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { Nav } from "./nav";
import { StoreSwitcher } from "./store-switcher";
import { SyncButton } from "./sync-button";

export async function Sidebar() {
  const demo = isDemo();
  const viewer = await requireViewer();
  const [runs, stores, currentId] = await Promise.all([listSyncRuns(10), visibleStores(), currentStoreId()]);
  const prefs = await prefsFor(currentId);
  const switcher = await Promise.all(stores.map(async (s) => ({ id: s.id, name: s.name, currency: (await settingsFor(s.id)).currency })));
  const owner = viewer.role === "owner" && !demo;
  const last = runs[0];
  const lastMeta = runs.find((r) => r.provider === "meta" && r.status !== "running");
  const metaTokenExpired = lastMeta?.status === "error" && isMetaTokenError(lastMeta.message);
  const tone = !last ? "neutral" : last.status === "error" ? "danger" : last.status === "running" ? "warning" : "success";
  const label = !last
    ? "Not synced yet"
    : last.status === "running"
      ? "Sync in progress"
      : last.status === "error"
        ? "Last sync failed"
        : `Synced ${relativeTime(last.finishedAt ?? last.startedAt)}`;

  return (
    <aside className="flex h-full flex-col gap-7 overflow-y-auto bg-[var(--nav-bg)] px-3 pt-5 pb-4 text-[var(--nav-fg)]">
      <div className="flex items-center justify-between px-2">
        <Link href="/" className="rounded-md">
          <Logo />
        </Link>
        {demo ? <span className="rounded-full bg-[var(--nav-hover)] px-2 py-0.5 text-[11.5px] font-medium">Demo</span> : null}
      </div>

      <Suspense>
        <StoreSwitcher stores={switcher} currentId={currentId} canAdd={owner} />
      </Suspense>

      <Suspense>
        <Nav stores={owner || demo} team={owner} account={viewer.kind === "user"} home={prefs.homePage} />
      </Suspense>

      <div className="mt-auto grid gap-3.5">
        <div className="grid gap-2 px-2">
          <div>
            <Link href="/sync" className="flex items-center gap-1.5 text-[12.5px] text-[var(--nav-muted)] hover:text-[var(--nav-fg)]">
              <span
                aria-hidden
                className={cn(
                  "inline-block size-1.5 rounded-full",
                  tone === "success" ? "bg-[#6ee7a8]" : tone === "danger" ? "bg-[var(--stamp)]" : tone === "warning" ? "bg-[#f5c046]" : "bg-[var(--nav-muted)]",
                )}
              />
              {label}
            </Link>
          </div>
          {metaTokenExpired ? (
            <Link href="/connections" className="rounded-md bg-[var(--stamp)] px-2 py-1.5 text-xs font-medium text-white hover:underline">
              Meta token expired: reconnect Meta
            </Link>
          ) : null}
          <SyncButton
            disabled={!viewer.canEdit}
            disabledReason={demo ? "Syncing is off in the read-only demo" : "Your role is Analyst: syncing is for owners and admins"}
          />
        </div>
        <div className="border-t border-[var(--nav-hover)] px-2 pt-3.5">
          <ThemeQuickSwitch />
        </div>
        <div className="flex items-center justify-between px-2">
          <a
            href={brand.urls.repo}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md text-[12.5px] text-[var(--nav-muted)] hover:text-[var(--nav-fg)]"
          >
            Source code <ExternalLink className="size-3" aria-hidden />
          </a>
          {viewer.user ? (
            <form action={logoutAction} className="flex min-w-0 items-center gap-1.5">
              <Link href="/account" className="min-w-0 truncate text-[12.5px] text-[var(--nav-muted)] hover:text-[var(--nav-fg)]" title={viewer.user.email}>
                {viewer.user.name}
              </Link>
              <button
                aria-label="Sign out"
                title="Sign out"
                className="grid size-7 place-items-center rounded-[var(--radius-control)] text-[var(--nav-muted)] hover:bg-[var(--nav-hover)] hover:text-[var(--nav-fg)]"
              >
                <LogOut className="size-4" aria-hidden />
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
