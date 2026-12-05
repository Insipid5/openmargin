"use client";

import {
  Bell,
  Boxes,
  ArrowLeftRight,
  CalendarCheck,
  ClipboardCheck,
  Cable,
  CircleUser,
  Coins,
  FileSpreadsheet,
  GitCompareArrows,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Megaphone,
  ReceiptText,
  Radar,
  Route,
  Scale,
  Settings2,
  Store,
  TrendingUp,
  Truck,
  UserCog,
  Users,
} from "lucide-react";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";

const REPORTS = [
  { href: "/today", label: "Today", icon: CalendarCheck },
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/ads", label: "Ads", icon: Megaphone },
  { href: "/attribution", label: "Attribution", icon: Route },
  { href: "/products", label: "Products", icon: Boxes },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/orders", label: "Orders", icon: ReceiptText },
  { href: "/profit-change", label: "Why profit changed", icon: TrendingUp },
  { href: "/pnl", label: "Monthly P&L", icon: FileSpreadsheet },
  { href: "/data-health", label: "Data health", icon: HeartPulse },
  { href: "/side-by-side", label: "Side-by-side check", icon: GitCompareArrows },
];

const SETUP = [
  { href: "/setup", label: "Setup checklist", icon: ClipboardCheck },
  { href: "/connections", label: "Connections", icon: Cable },
  { href: "/settings", label: "Costs & settings", icon: Settings2 },
  { href: "/costs", label: "Cost rules", icon: Truck },
  { href: "/cogs", label: "COGS ledger", icon: Scale },
  { href: "/ad-spend", label: "Other ad spend", icon: Coins },
  { href: "/import", label: "Import & export", icon: ArrowLeftRight },
  { href: "/attribution/pixel", label: "Pixel", icon: Radar },
  { href: "/digest", label: "Digest & alerts", icon: Bell },
  { href: "/settings/api", label: "API & MCP", icon: KeyRound },
  { href: "/sync", label: "Sync log", icon: ListChecks },
];

/** Carries the selected date range between report pages. */
function withRange(href: string, params: URLSearchParams) {
  const [path, query] = href.split("?");
  const keep = new URLSearchParams(query);
  for (const k of ["range", "from", "to"]) {
    const v = params.get(k);
    if (v) keep.set(k, v);
  }
  const q = keep.toString();
  return q ? `${path}?${q}` : path!;
}

const OWNER = [
  { href: "/stores", label: "Stores & currency", icon: Store },
  { href: "/team", label: "Team & audit log", icon: UserCog },
];

const ACCOUNT = [{ href: "/account", label: "Your account", icon: CircleUser }];

export function Nav({ stores = false, team = false, account = false, home = "overview" }: { stores?: boolean; team?: boolean; account?: boolean; home?: "overview" | "today" }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const setup = [...SETUP, ...OWNER.filter((x) => (x.href === "/stores" ? stores : team)), ...(account ? ACCOUNT : [])];
  // On a phone the setup list (up to 11 links) is folded away unless a setup page is open; the desktop sidebar always shows it.
  const onSetupPage = setup.some((x) => pathname === x.href || pathname.startsWith(`${x.href}/`));
  const [setupOpen, setSetupOpen] = useState(onSetupPage);
  const item = (l: (typeof REPORTS)[number], carry: boolean) => {
    // The longest matching item wins, so /settings/api does not also light up /settings.
    const all = [...REPORTS, ...setup].filter((x) => x.href !== "/" && (pathname === x.href || pathname.startsWith(`${x.href}/`)));
    const best = all.sort((a, b) => b.href.length - a.href.length)[0];
    const active = l.href === "/" ? pathname === "/" && params.get("view") !== "all" : best?.href === l.href;
    const Icon = l.icon;
    return (
      <li key={l.href}>
        <Link
          // With Today as the start page, "/" lands there; the Overview link says which page it wants.
          href={l.href === "/" && home === "today" ? withRange("/?view=store", params) : carry ? withRange(l.href, params) : l.href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-[14px] text-[var(--nav-muted)] transition-colors hover:bg-[var(--nav-hover)] hover:text-[var(--nav-fg)]",
            active && "bg-[var(--nav-active-bg)] font-semibold text-[var(--nav-active-fg)] hover:bg-[var(--nav-active-bg)]",
          )}
        >
          <Icon className="size-4 opacity-80" aria-hidden />
          {l.label}
        </Link>
      </li>
    );
  };
  return (
    <nav aria-label="Main" className="grid gap-5">
      <ul className="grid gap-0.5">{REPORTS.map((l) => item(l, true))}</ul>
      <div>
        <p className="mb-1.5 hidden px-2.5 text-[12.5px] text-[var(--nav-muted)] opacity-80 lg:block">Setup</p>
        <button
          type="button"
          aria-expanded={setupOpen}
          aria-controls="nav-setup"
          onClick={() => setSetupOpen((o) => !o)}
          className="mb-1.5 flex w-full items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1 text-left text-[12.5px] text-[var(--nav-muted)] hover:text-[var(--nav-fg)] lg:hidden"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", !setupOpen && "-rotate-90")} aria-hidden />
          Setup ({setup.length})
        </button>
        <ul id="nav-setup" className={cn("grid gap-0.5", !setupOpen && "hidden lg:grid")}>
          {setup.map((l) => item(l, false))}
        </ul>
      </div>
    </nav>
  );
}

