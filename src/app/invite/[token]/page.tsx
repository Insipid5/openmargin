import { and, eq, gt, isNull } from "drizzle-orm";
import Link from "next/link";
import { AcceptInviteForm } from "@/components/login-form";
import { getDb } from "@/db";
import { invites } from "@/db/schema";
import { hashToken } from "@/lib/auth";
import { env } from "@/lib/env";
import { themeSlots } from "@/themes/slots";

export const metadata = { title: "Join the team" };
export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { LoginFrame } = await themeSlots();
  const db = await getDb();
  const [invite] =
    env.demo || token.length > 100
      ? []
      : await db
          .select({ email: invites.email, role: invites.role })
          .from(invites)
          .where(and(eq(invites.tokenHash, hashToken(token)), isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())));
  return (
    <main>
      <LoginFrame title="Join the team">
        {invite ? (
          <AcceptInviteForm token={token} email={invite.email} role={invite.role} />
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-fg-2">This invitation link has expired, was revoked or was already used. Ask the owner for a new one.</p>
            <p className="mt-4 text-[12.5px] text-muted">
              <Link href="/login" className="font-medium text-profit hover:underline">
                Sign in
              </Link>
            </p>
          </>
        )}
      </LoginFrame>
    </main>
  );
}
