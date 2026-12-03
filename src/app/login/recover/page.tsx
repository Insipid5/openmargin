import Link from "next/link";
import { RecoverForm } from "@/components/login-form";
import { env } from "@/lib/env";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Recover the owner account" };
export const dynamic = "force-dynamic";

export default async function RecoverPage() {
  const { LoginFrame } = await themeSlots();
  return (
    <main>
      <LoginFrame title="Recover the owner account">
        {env.demo || !env.adminPassword ? (
          <p className="text-[13px] leading-relaxed text-fg-2">
            Recovery needs the <code className="rounded bg-surface-2 px-1 font-mono text-[12px]">ADMIN_PASSWORD</code> environment variable. Set it on the
            server, restart, and come back here.
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-muted">
              For the owner who lost their password or authenticator. Whoever knows the server&apos;s ADMIN_PASSWORD can reset the owner&apos;s password here;
              their two-factor sign-in is turned off and every session of theirs ends. This is written to the audit log.
            </p>
            <RecoverForm />
          </>
        )}
        <p className="mt-4 text-[12.5px] text-muted">
          <Link href="/login" className="font-medium text-profit hover:underline">
            Back to sign in
          </Link>
        </p>
      </LoginFrame>
    </main>
  );
}
