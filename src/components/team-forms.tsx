"use client";

import { useActionState, useState } from "react";
import { createInviteAction, updateMemberAction } from "@/app/team-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

interface StoreOption {
  id: number;
  name: string;
}

/** "All stores" or a list of store checkboxes. */
function StoreAccess({ stores, idPrefix, allStores, storeIds, disabled }: { stores: StoreOption[]; idPrefix: string; allStores: boolean; storeIds: number[]; disabled?: boolean }) {
  const [all, setAll] = useState(allStores);
  return (
    <fieldset className="grid gap-1.5" disabled={disabled}>
      <legend className="mb-1 text-[13px] font-medium">Stores</legend>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="allStores" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4 accent-[var(--profit)]" />
        All stores, including ones added later
      </label>
      {stores.map((s) => (
        <label key={s.id} htmlFor={`${idPrefix}-store-${s.id}`} className="flex items-center gap-2 pl-6 text-[13px] has-disabled:opacity-60">
          <input
            id={`${idPrefix}-store-${s.id}`}
            type="checkbox"
            name="store"
            value={s.id}
            defaultChecked={storeIds.includes(s.id)}
            disabled={all}
            className="size-4 accent-[var(--profit)]"
          />
          {s.name}
        </label>
      ))}
    </fieldset>
  );
}

export function InviteForm({ stores, emailReady, disabled }: { stores: StoreOption[]; emailReady: boolean; disabled?: boolean }) {
  const [state, action, pending] = useActionState(createInviteAction, {});
  return (
    <form action={action} className="grid gap-4 px-5 pb-5">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Field label="Role" htmlFor="invite-role" hint="Admins change settings, costs and connections of their stores. Analysts only read.">
            <Select id="invite-role" name="role" defaultValue="analyst" disabled={disabled}>
              <option value="analyst">Analyst (read-only)</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
          <Field label="Email (optional)" htmlFor="invite-email" hint="When set, only this address can use the link.">
            <Input id="invite-email" name="email" type="email" autoComplete="off" disabled={disabled} />
          </Field>
          <Field label="Link expires after" htmlFor="invite-expires">
            <Select id="invite-expires" name="expires" defaultValue="72" disabled={disabled}>
              <option value="24">24 hours</option>
              <option value="72">3 days</option>
              <option value="168">7 days</option>
            </Select>
          </Field>
          <label className="flex items-start gap-2 text-[13px] has-disabled:opacity-60">
            <input type="checkbox" name="send" disabled={disabled || !emailReady} className="mt-0.5 size-4 accent-[var(--profit)]" />
            <span>Also email the link{emailReady ? "" : " (needs RESEND_API_KEY or BREVO_API_KEY, or SMTP_URL, and SMTP_FROM)"}</span>
          </label>
        </div>
        <StoreAccess stores={stores} idPrefix="invite" allStores={false} storeIds={stores.length === 1 ? [stores[0]!.id] : []} disabled={disabled} />
      </div>
      <div>
        <Button type="submit" variant="primary" disabled={disabled || pending}>
          {pending ? "Creating…" : "Create invitation link"}
        </Button>
      </div>
      <FormMessage state={state} />
      {state.link ? (
        <div className="grid gap-1.5" data-testid="invite-link">
          <label htmlFor="invite-link" className="text-[13px] font-medium">
            Invitation link (works once)
          </label>
          <Input id="invite-link" readOnly value={state.link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-[12px]" />
        </div>
      ) : null}
    </form>
  );
}

export function MemberAccessForm({
  userId,
  name,
  role,
  allStores,
  storeIds,
  stores,
  disabled,
}: {
  userId: number;
  name: string;
  role: "admin" | "analyst";
  allStores: boolean;
  storeIds: number[];
  stores: StoreOption[];
  disabled?: boolean;
}) {
  const [state, action, pending] = useActionState(updateMemberAction, {});
  return (
    <details className="text-left text-[13px]">
      <summary className="cursor-pointer font-medium text-profit hover:underline">Change access</summary>
      <form action={action} className="mt-2 grid gap-3 rounded-[var(--radius-control)] border border-border p-3">
        <input type="hidden" name="userId" value={userId} />
        <Field label={`Role of ${name}`} htmlFor={`role-${userId}`}>
          <Select id={`role-${userId}`} name="role" defaultValue={role} disabled={disabled}>
            <option value="analyst">Analyst (read-only)</option>
            <option value="admin">Admin</option>
          </Select>
        </Field>
        <StoreAccess stores={stores} idPrefix={`member-${userId}`} allStores={allStores} storeIds={storeIds} disabled={disabled} />
        <div>
          <Button type="submit" variant="primary" size="sm" disabled={disabled || pending}>
            Save access
          </Button>
        </div>
        <FormMessage state={state} />
      </form>
    </details>
  );
}
