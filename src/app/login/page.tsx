import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { brand } from "@/config/brand";
import { authMode, isSignedIn, usersExist } from "@/lib/auth";
import { env } from "@/lib/env";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const mode = await authMode();
  if (mode !== "locked" && (await isSignedIn())) redirect("/");
  const { LoginFrame } = await themeSlots();
  const bootstrap = mode === "password" && !(await usersExist());
  const recovered = (await searchParams).recovered === "1";

  return (
    <main>
      <LoginFrame title={`Sign in to ${brand.name}`}>
        {mode === "locked" ? (
          <p className="text-[13px] leading-relaxed text-fg-2">
            This server has no accounts and no admin password yet. Set the <code className="rounded bg-surface-2 px-1 font-mono text-[12px]">ADMIN_PASSWORD</code>{" "}
            environment variable and restart, then sign in with it to create the owner account.
          </p>
        ) : (
          <>
            <p className="text-[13px] text-muted">
              {bootstrap
                ? "First sign-in: enter your email and the ADMIN_PASSWORD set on this server. That creates the owner account; invite the rest of the team from Team."
                : recovered
                  ? "The owner's password was reset. Sign in with the new one."
                  : "Sign in with your email and password."}
            </p>
            <LoginForm bootstrap={bootstrap} />
            {!bootstrap && env.adminPassword ? (
              <p className="mt-4 text-[12.5px] text-muted">
                Owner locked out?{" "}
                <Link href="/login/recover" className="font-medium text-profit hover:underline">
                  Recover with ADMIN_PASSWORD
                </Link>
              </p>
            ) : null}
          </>
        )}
      </LoginFrame>
    </main>
  );
}
