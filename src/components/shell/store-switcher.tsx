"use client";

import { Check, ChevronsUpDown, Layers, Plus, Store } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { switchStoreAction } from "@/app/store-actions";
import { cn } from "@/lib/utils";

export interface SwitcherStore {
  id: number;
  name: string;
  currency: string;
}

/**
 * The store switcher at the top of the sidebar: an inline disclosure (no popover),
 * so it reads the same in every theme and inside the phone drawer. Switching posts
 * a form, so it works without JavaScript too.
 */
export function StoreSwitcher({ stores, currentId, canAdd }: { stores: SwitcherStore[]; currentId: number; canAdd: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const allView = pathname === "/" && params.get("view") === "all";
  const current = stores.find((s) => s.id === currentId) ?? stores[0];
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname, params]);
  if (!current) return null;

  const row =
    "flex min-h-8 w-full items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-1 text-left text-[13.5px] text-[var(--nav-muted)] transition-colors hover:bg-[var(--nav-hover)] hover:text-[var(--nav-fg)]";
  const label = allView ? "All stores" : current.name;

  return (
    <details ref={ref} className="group/stores" data-testid="store-switcher">
      <summary
        aria-label={`Store: ${label}. Switch store`}
        className="flex cursor-pointer list-none items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--nav-hover)] px-2.5 py-2 text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] [&::-webkit-details-marker]:hidden"
      >
        {allView ? <Layers className="size-4 shrink-0 opacity-80" aria-hidden /> : <Store className="size-4 shrink-0 opacity-80" aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold">{label}</span>
          <span className="block text-[11.5px] text-[var(--nav-muted)]">
            {allView ? `${stores.length} stores combined` : `${current.currency} · ${stores.length > 1 ? `${stores.length} stores` : "1 store"}`}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-[var(--nav-muted)]" aria-hidden />
      </summary>
      <ul aria-label="Stores" className="mt-1.5 grid gap-0.5">
        {stores.map((s) => {
          const active = !allView && s.id === current.id;
          return (
            <li key={s.id}>
              <form action={switchStoreAction.bind(null, s.id)}>
                <button type="submit" aria-current={active ? "true" : undefined} className={cn(row, active && "font-semibold text-[var(--nav-fg)]")}>
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="font-mono text-[11px] opacity-80">{s.currency}</span>
                  {active ? <Check className="size-3.5" aria-hidden /> : <span className="size-3.5" aria-hidden />}
                </button>
              </form>
            </li>
          );
        })}
        {stores.length > 1 ? (
          <li>
            <Link href="/?view=all" aria-current={allView ? "true" : undefined} className={cn(row, allView && "font-semibold text-[var(--nav-fg)]")}>
              <span className="min-w-0 flex-1 truncate">All stores, combined</span>
              <Layers className="size-3.5" aria-hidden />
            </Link>
          </li>
        ) : null}
        {canAdd ? (
          <li>
            <Link href="/stores" className={row}>
              <span className="min-w-0 flex-1 truncate">Add or manage stores</span>
              <Plus className="size-3.5" aria-hidden />
            </Link>
          </li>
        ) : null}
      </ul>
    </details>
  );
}
