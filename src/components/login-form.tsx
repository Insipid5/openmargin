"use client";

import { useActionState, useState } from "react";
import { acceptInviteAction, cancelSecondFactorAction, loginAction, recoverOwnerAction, verifySecondFactorAction } from "@/app/auth-actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

/** Email and password. Before any account exists, the password is ADMIN_PASSWORD and the email becomes the owner's. */
export function LoginForm({ bootstrap = false }: { bootstrap?: boolean }) {
  const [state, action, pending] = useActionState(loginAction, {});
  // Kept after a wrong password (React clears uncontrolled fields after every submit).
  const [email, setEmail] = useState("");
  return (
    <form action={action} className="mt-6 grid gap-4">
      <Field label="Email" htmlFor="email" hint={bootstrap ? "This becomes the owner account." : undefined}>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password" hint={bootstrap ? "The ADMIN_PASSWORD set on the server." : undefined}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Signing in…" : bootstrap ? "Create owner and sign in" : "Sign in"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function SecondFactorForm() {
  const [state, action, pending] = useActionState(verifySecondFactorAction, {});
  return (
    <div className="mt-6 grid gap-3">
      <form action={action} className="grid gap-4">
        <Field label="Authentication code" htmlFor="code" hint="The 6-digit code from your authenticator app, or a recovery code.">
          <Input id="code" name="code" inputMode="text" autoComplete="one-time-code" required autoFocus maxLength={20} className="font-mono tracking-[0.2em]" />
        </Field>
        <Button type="submit" variant="primary" size="lg" disabled={pending}>
          {pending ? "Checking…" : "Verify"}
        </Button>
        <FormMessage state={state} />
      </form>
      <form action={cancelSecondFactorAction}>
        <Button type="submit" variant="ghost" size="md" className="w-full">
          Use another account
        </Button>
      </form>
    </div>
  );
}

export function AcceptInviteForm({ token, email, role }: { token: string; email: string | null; role: string }) {
  const [state, action, pending] = useActionState(acceptInviteAction, {});
  return (
    <form action={action} className="mt-6 grid gap-4">
      <input type="hidden" name="token" value={token} />
      <p className="text-[13px] text-fg-2">
        You are invited as <b>{role === "admin" ? "Admin" : "Analyst"}</b>.{" "}
        {role === "admin" ? "Admins change settings, costs and connections of their stores." : "Analysts see the reports but change nothing."}
      </p>
      <Field label="Your name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required autoFocus maxLength={80} />
      </Field>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required defaultValue={email ?? undefined} readOnly={Boolean(email)} />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 12 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Field label="Repeat the password" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Creating your account…" : "Create account"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function RecoverForm() {
  const [state, action, pending] = useActionState(recoverOwnerAction, {});
  return (
    <form action={action} className="mt-6 grid gap-4">
      <Field label="Owner's email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </Field>
      <Field label="ADMIN_PASSWORD" htmlFor="adminPassword" hint="From the server's environment.">
        <Input id="adminPassword" name="adminPassword" type="password" autoComplete="off" required />
      </Field>
      <Field label="New password" htmlFor="password" hint="At least 12 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Field label="Repeat the new password" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Resetting…" : "Reset the owner's password"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
