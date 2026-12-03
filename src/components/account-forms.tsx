"use client";

import { useActionState, useState } from "react";
import {
  changePasswordAction,
  confirmTotpAction,
  disableTotpAction,
  regenerateRecoveryCodesAction,
  startTotpAction,
  updateProfileAction,
  type RecoveryCodesState,
  type TotpSetupState,
} from "@/app/auth-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, {});
  return (
    <form action={action} className="grid max-w-[520px] gap-3">
      <Field label="Name" htmlFor="profile-name">
        <Input id="profile-name" name="name" defaultValue={name} required maxLength={80} autoComplete="name" />
      </Field>
      <Field label="Email" htmlFor="profile-email" hint="Your sign-in. The owner can invite you again under another address.">
        <Input id="profile-email" value={email} readOnly disabled />
      </Field>
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          Save name
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, {});
  return (
    <form action={action} className="grid max-w-[520px] gap-3">
      <Field label="Current password" htmlFor="pw-current">
        <Input id="pw-current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="New password" htmlFor="pw-new" hint="At least 12 characters. Other browsers are signed out.">
        <Input id="pw-new" name="password" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Field label="Repeat the new password" htmlFor="pw-confirm">
        <Input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <div>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Changing…" : "Change password"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="grid gap-2 rounded-[var(--radius-control)] border border-border bg-surface-2 p-4" data-testid="recovery-codes">
      <p className="text-[13px] font-medium">Recovery codes: save them now, they are shown only once.</p>
      <p className="text-xs text-muted">Each works once instead of an authenticator code, if you lose your phone.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13px] sm:grid-cols-5">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

/** Two-factor sign-in: start (secret + otpauth link), confirm with a code, then recovery codes. */
export function TotpSetup({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<TotpSetupState>({});
  const [starting, setStarting] = useState(false);
  const [confirmState, confirmAction, confirming] = useActionState(confirmTotpAction, {} as RecoveryCodesState);
  const [disableState, disableAction, disabling] = useActionState(disableTotpAction, {});
  const [regenState, regenAction, regenerating] = useActionState(regenerateRecoveryCodesAction, {} as RecoveryCodesState);

  if (confirmState.codes) {
    return (
      <div className="grid gap-3">
        <FormMessage state={confirmState} />
        <RecoveryCodes codes={confirmState.codes} />
      </div>
    );
  }

  if (enabled) {
    return (
      <div className="grid max-w-[620px] gap-5">
        <p className="text-[13px] text-fg-2">Two-factor sign-in is on: after your password you enter a code from your authenticator app.</p>
        <form action={regenAction} className="grid gap-3">
          <Field label="Password, to make new recovery codes" htmlFor="regen-password">
            <Input id="regen-password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          <div>
            <Button type="submit" variant="outline" disabled={regenerating}>
              New recovery codes
            </Button>
          </div>
          <FormMessage state={regenState} />
          {regenState.codes ? <RecoveryCodes codes={regenState.codes} /> : null}
        </form>
        <form action={disableAction} className="grid gap-3 border-t border-border pt-4">
          <Field label="Password, to turn two-factor sign-in off" htmlFor="disable-password">
            <Input id="disable-password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          <div>
            <Button type="submit" variant="danger" disabled={disabling}>
              Turn off two-factor sign-in
            </Button>
          </div>
          <FormMessage state={disableState} />
        </form>
      </div>
    );
  }

  if (!setup.secret) {
    return (
      <div className="grid gap-3">
        <p className="max-w-[70ch] text-[13px] text-fg-2">
          Off. Turn it on to ask for a 6-digit code from an authenticator app (1Password, Google Authenticator, Authy, Aegis …) after your password.
        </p>
        <div>
          <Button
            type="button"
            variant="primary"
            disabled={starting}
            onClick={async () => {
              setStarting(true);
              setSetup(await startTotpAction());
              setStarting(false);
            }}
          >
            {starting ? "Preparing…" : "Set up two-factor sign-in"}
          </Button>
        </div>
        <FormMessage state={setup} />
      </div>
    );
  }

  return (
    <form action={confirmAction} className="grid max-w-[620px] gap-4">
      <ol className="grid list-decimal gap-2 pl-5 text-[13px] text-fg-2">
        <li>
          In your authenticator app, add an account with this key (time-based, 6 digits), or{" "}
          <a href={setup.uri} className="font-medium text-profit hover:underline">
            open this link on your phone
          </a>
          .
        </li>
        <li>Enter the code it shows.</li>
      </ol>
      <div className="grid gap-1.5">
        <label htmlFor="totp-secret" className="text-[13px] font-medium">
          Setup key
        </label>
        <Input
          id="totp-secret"
          readOnly
          value={setup.secret.match(/.{1,4}/g)!.join(" ")}
          onFocus={(e) => e.currentTarget.select()}
          className="font-mono tracking-wider"
          data-secret={setup.secret}
        />
      </div>
      <Field label="Code from the app" htmlFor="totp-code">
        <Input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} className="w-40 font-mono tracking-[0.2em]" />
      </Field>
      <div>
        <Button type="submit" variant="primary" disabled={confirming}>
          {confirming ? "Checking…" : "Turn on"}
        </Button>
      </div>
      <FormMessage state={confirmState} />
    </form>
  );
}
