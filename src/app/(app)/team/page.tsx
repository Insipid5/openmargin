import { asc, desc } from "drizzle-orm";
import { removeMemberAction, revokeInviteAction } from "@/app/team-actions";
import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/shell/page-header";
import { InviteForm, MemberAccessForm } from "@/components/team-forms";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { getDb } from "@/db";
import { invites, userStores, users } from "@/db/schema";
import { isDemo, requireOwnerPage } from "@/lib/auth";
import { listAudit } from "@/lib/audit";
import { emailReady } from "@/lib/notify/send";
import { listAllStores } from "@/lib/stores";

export const metadata = { title: "Team & audit log" };

const dateTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const ROLE = { owner: "Owner", admin: "Admin", analyst: "Analyst" } as const;

export default async function TeamPage() {
  const viewer = await requireOwnerPage();
  const accounts = viewer.kind === "user";
  const readOnly = isDemo() || !accounts;
  const db = await getDb();
  const [members, access, pending, stores, log] = await Promise.all([
    db.select().from(users).orderBy(asc(users.id)),
    db.select().from(userStores),
    db.select().from(invites).orderBy(desc(invites.createdAt)).limit(50),
    listAllStores(),
    listAudit(200),
  ]);
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const storeOptions = stores.map((s) => ({ id: s.id, name: s.name }));
  // A server component renders once per request, so reading the clock here is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const openInvites = pending.filter((i) => !i.usedAt && !i.revokedAt && i.expiresAt.getTime() > now);

  return (
    <>
      <PageHeader title="Team & audit log" description="Who can sign in, what they may do, and which stores they see. Every sign-in and change is in the audit log below." />
      {isDemo() ? (
        <p role="note" className="mb-4 rounded-xl border border-border bg-surface-2 px-4 py-3 text-[13px] text-fg-2">
          This is the public demo: it has no accounts and nothing can be changed. On your own server the first sign-in with ADMIN_PASSWORD creates the owner account, and then you invite the team here.
        </p>
      ) : !accounts ? (
        <p role="note" className="mb-4 rounded-xl border border-border bg-surface-2 px-4 py-3 text-[13px] text-fg-2">
          Accounts are off on this server: there is no ADMIN_PASSWORD, so everything is open (local development). Set ADMIN_PASSWORD and restart; the first
          sign-in creates the owner account, and then you can invite the team.
        </p>
      ) : null}
      <div className="grid gap-4">
        <Panel>
          <PanelHeader
            title="Members"
            description="Owner: everything, including the team and the stores. Admin: settings, costs, connections and syncs of their stores. Analyst: reads reports only."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <caption className="sr-only">Team members</caption>
              <thead className="label text-muted">
                <tr>
                  {["Member", "Role", "Stores", "Two-factor", "Last sign-in", ""].map((x) => (
                    <th key={x || "actions"} scope="col" className="px-5 py-2 text-left font-medium">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const ids = access.filter((a) => a.userId === m.id).map((a) => a.storeId);
                  const all = m.role === "owner" || m.allStores;
                  return (
                    <tr key={m.id} className="rule-t align-top">
                      <th scope="row" className="px-5 py-2.5 text-left font-medium">
                        {m.name}
                        <span className="block text-xs font-normal text-muted">{m.email}</span>
                      </th>
                      <td className="px-5 py-2.5">
                        <Badge tone={m.role === "owner" ? "success" : "neutral"}>{ROLE[m.role]}</Badge>
                      </td>
                      <td className="px-5 py-2.5 text-fg-2">{all ? "All stores" : ids.length ? ids.map((id) => storeName.get(id) ?? `#${id}`).join(", ") : <Badge tone="warning">None</Badge>}</td>
                      <td className="px-5 py-2.5">{m.totpEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</td>
                      <td className="px-5 py-2.5 whitespace-nowrap text-fg-2">{m.lastSignInAt ? dateTime.format(m.lastSignInAt) : "Never"}</td>
                      <td className="px-5 py-2.5 text-right">
                        {m.role === "owner" ? (
                          <span className="text-xs text-muted">{m.id === viewer.user?.id ? "You" : ""}</span>
                        ) : (
                          <div className="grid justify-items-end gap-2">
                            <MemberAccessForm userId={m.id} name={m.name} role={m.role} allStores={m.allStores} storeIds={ids} stores={storeOptions} disabled={readOnly} />
                            <ActionButton action={removeMemberAction.bind(null, m.id)} variant="danger" confirmText={`Remove ${m.name}? They are signed out everywhere.`} disabled={readOnly}>
                              Remove
                            </ActionButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {members.length === 0 ? (
                  <tr className="rule-t">
                    <td colSpan={6} className="px-5 py-3 text-muted">
                      No accounts yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Invite someone"
            description="Creates a link that works once and expires. Send it however you like; nothing is emailed unless you tick the box and SMTP is set up."
          />
          <InviteForm stores={storeOptions} emailReady={emailReady()} disabled={readOnly} />
          {openInvites.length ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full min-w-[560px] text-[13px]">
                <caption className="sr-only">Open invitations</caption>
                <tbody>
                  {openInvites.map((i) => (
                    <tr key={i.id} className="rule-t">
                      <th scope="row" className="px-5 py-2 text-left font-medium">
                        {i.email ?? "Anyone with the link"}
                      </th>
                      <td className="px-5 py-2 text-fg-2">{i.role === "admin" ? "Admin" : "Analyst"}</td>
                      <td className="px-5 py-2 text-fg-2">{i.allStores ? "All stores" : i.storeIds.map((id) => storeName.get(id) ?? `#${id}`).join(", ")}</td>
                      <td className="px-5 py-2 whitespace-nowrap text-fg-2">Expires {dateTime.format(i.expiresAt)}</td>
                      <td className="px-5 py-2 text-right">
                        <ActionButton action={revokeInviteAction.bind(null, i.id)} variant="danger" disabled={readOnly}>
                          Revoke
                        </ActionButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>

        <Panel>
          <PanelHeader title="Audit log" description="The latest 200 sign-ins, sign-outs and changes, newest first. Passwords, codes and tokens are never written here." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[13px]">
              <caption className="sr-only">Audit log</caption>
              <thead className="label text-muted">
                <tr>
                  {["When", "Who", "What", "Store", "Details", "Address"].map((x) => (
                    <th key={x} scope="col" className="px-5 py-2 text-left font-medium">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.id} className="rule-t">
                    <td className="px-5 py-1.5 whitespace-nowrap text-fg-2">{dateTime.format(e.at)}</td>
                    <td className="px-5 py-1.5">{e.userName ?? e.actor ?? "—"}</td>
                    <td className="px-5 py-1.5">
                      <code className="font-mono text-[12px]">{e.action}</code>
                    </td>
                    <td className="px-5 py-1.5 text-fg-2">{e.storeId ? (storeName.get(e.storeId) ?? `#${e.storeId}`) : ""}</td>
                    <td className="max-w-[340px] truncate px-5 py-1.5 text-fg-2" title={e.detail ?? undefined}>
                      {e.detail}
                    </td>
                    <td className="px-5 py-1.5 font-mono text-[12px] text-muted">{e.ip}</td>
                  </tr>
                ))}
                {log.length === 0 ? (
                  <tr className="rule-t">
                    <td colSpan={6} className="px-5 py-3 text-muted">
                      Nothing yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}
