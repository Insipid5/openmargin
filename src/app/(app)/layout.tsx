import type { ReactNode } from "react";
import { logoutAction } from "@/app/auth-actions";
import { Logo } from "@/components/shell/logo";
import { Sidebar } from "@/components/shell/sidebar";
import { MobileNav } from "@/components/shell/mobile-nav";
import { Button } from "@/components/ui/button";
import { requireViewer } from "@/lib/auth";
import { visibleStores } from "@/lib/stores";
import { themeSlots } from "@/themes/slots";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const viewer = await requireViewer();
  if (!(await visibleStores()).length) {
    // A team member without access to any store sees nothing but this.
    const { LoginFrame } = await themeSlots();
    return (
      <main>
        <LoginFrame title="No store yet">
          <p className="text-[13px] leading-relaxed text-fg-2">
            {viewer.user ? `Signed in as ${viewer.user.email}. ` : ""}You do not have access to any store yet. Ask the owner to give you access under Team.
          </p>
          {viewer.user ? (
            <form action={logoutAction} className="mt-5">
              <Button type="submit" variant="outline" size="md">
                Sign out
              </Button>
            </form>
          ) : null}
        </LoginFrame>
      </main>
    );
  }
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[236px_1fr]">
      <div data-shell="side" className="hidden border-r border-[var(--nav-border)] bg-[var(--nav-bg)] lg:block">
        <div className="sticky top-0 h-dvh">
          <Sidebar />
        </div>
      </div>
      <MobileNav logo={<Logo />}>
        <Sidebar />
      </MobileNav>
      <main id="main" className="min-w-0 px-4 pt-5 pb-16 sm:px-6 lg:px-9 lg:pt-8">
        <div data-shell="stage" className="mx-auto max-w-[1320px]">
          {children}
        </div>
      </main>
    </div>
  );
}
