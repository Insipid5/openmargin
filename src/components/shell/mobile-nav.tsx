"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import Link from "next/link";

/** Top bar with a slide-over menu below the lg breakpoint. */
export function MobileNav({ logo, children }: { logo: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Navigating closes the menu (during render, not in an effect).
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
  }

  const iconButton = "grid size-9 place-items-center rounded-[var(--radius-control)] text-[var(--nav-fg)] hover:bg-[var(--nav-hover)] [&_svg]:size-5";
  return (
    <div className="lg:hidden">
      <div data-shell="topbar" className="sticky top-0 z-30 flex h-13 items-center justify-between bg-[var(--nav-bg)] px-4 text-[var(--nav-fg)]">
        <Link href="/" className="rounded-md" aria-label="Overview">
          {logo}
        </Link>
        <button type="button" className={iconButton} aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
          <Menu />
        </button>
      </div>
      {open ? (
        <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Menu">
          <button aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div data-shell="drawer" className="absolute inset-y-0 left-0 w-[272px] max-w-[85vw] bg-[var(--bg)] shadow-2xl">
            <button type="button" className={`${iconButton} absolute top-3.5 right-2 z-10`} aria-label="Close menu" onClick={() => setOpen(false)}>
              <X />
            </button>
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
}
