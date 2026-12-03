import { and, desc, eq, gt } from "drizzle-orm";
import { redirect } from "next/navigation";
import { logoutEverywhereAction } from "@/app/auth-actions";
import { PasswordForm, ProfileForm, TotpSetup } from "@/components/account-forms";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";
import { requireViewer } from "@/lib/auth";

export const metadata = { title: "Your account" };

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
const ROLE = { owner: "Owner", admin: "Admin", analyst: "Analyst" } as const;

/** A readable browser name from a user agent, for the sessions list. */
function browserName(ua: string | null): string {
  if (!ua) return "Unknown browser";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export default async function AccountPage() {
  const viewer = await requireViewer();
  if (!viewer.user) redirect("/");
  const db = await getDb();
  const [[user], active] = await Promise.all([
    db.select().from(users).where(eq(users.id, viewer.user.id)),
    db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, viewer.user.id), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.lastSeenAt)),
  ]);
  if (!user) redirect("/login");

  return (
    <>
      <PageHeader title="Your account" description={`Signed in as ${user.email}. Role: ${ROLE[user.role]}.`} />
      <div className="grid gap-4">
        <Panel>
          <PanelHeader title="Profile" />
          <div className="px-5 pb-5">
            <ProfileForm name={user.name} email={user.email} />
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Password" description="Stored as a scrypt hash; nobody can read it, not even the owner." />
          <div className="px-5 pb-5">
            <PasswordForm />
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Two-factor sign-in" actions={user.totpEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>} />
          <div className="px-5 pb-5">
            <TotpSetup enabled={user.totpEnabled} />
          </div>
        </Panel>
        <Panel>
          <PanelHeader
            title="Where you are signed in"
            description="Each browser has its own session for 30 days. Signing out everywhere ends all of them, this one too."
            actions={
              <form action={logoutEverywhereAction}>
                <Button type="submit" variant="danger" size="sm">
                  Sign out everywhere
                </Button>
              </form>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px]">
              <caption className="sr-only">Active sessions</caption>
              <thead className="label text-muted">
                <tr>
                  {["Browser", "Address", "Signed in", "Last active"].map((x) => (
                    <th key={x} scope="col" className="px-5 py-2 text-left font-medium">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {active.map((s) => (
                  <tr key={s.id} className="rule-t">
                    <th scope="row" className="px-5 py-2 text-left font-medium">
                      {browserName(s.userAgent)} {s.id === viewer.sessionId ? <Badge tone="success">This browser</Badge> : null}
                    </th>
                    <td className="px-5 py-2 font-mono text-[12px] text-fg-2">{s.ip ?? "—"}</td>
                    <td className="px-5 py-2 text-fg-2">{dateTime.format(s.createdAt)}</td>
                    <td className="px-5 py-2 text-fg-2">{dateTime.format(s.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}
