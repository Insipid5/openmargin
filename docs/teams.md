# Team logins

From 0.3.0 every person signs in with their own account. There are three roles:

| Role | Sees | Can change |
|---|---|---|
| **Owner** | every store | everything, plus the team (**Team & audit log**) and the stores (**Stores & currency**) |
| **Admin** | all stores, or the stores the owner picked | settings, costs, COGS ledger, other ad spend, connections, syncs, digest channels and API tokens of those stores |
| **Analyst** | all stores, or the stores the owner picked | nothing: reports only |

There is one owner. A team member without any store sees a "No store yet" page and nothing else.

## The first sign-in (and what ADMIN_PASSWORD is now)

1. Set `ADMIN_PASSWORD` (12 characters or more) and start the server.
2. Open the login page and sign in with **your email** and `ADMIN_PASSWORD`. That creates the owner account with that email; its password is `ADMIN_PASSWORD` until you change it under **Your account**.
3. From then on `ADMIN_PASSWORD` is not a login. It is only the **recovery path**: at `/login/recover` (the "Recover with ADMIN_PASSWORD" link on the login page), whoever knows it can give the owner a new password. That also turns off the owner's two-factor sign-in and ends all of the owner's sessions, and it is written to the audit log.

Keep `ADMIN_PASSWORD` set and secret if you want the recovery path. Remove it from the environment to switch recovery off; accounts keep working.

Upgrading from 0.2.x: sessions now live in the database, so every browser is signed out once. The first person to sign in after the upgrade, with any email and the existing `ADMIN_PASSWORD`, becomes the owner. Do that yourself right after the deploy.

Without accounts and without `ADMIN_PASSWORD`, a production server is locked; `npm run dev` stays open (local development only).

## Inviting people

**Team & audit log › Invite someone**: pick the role, the stores (or **All stores**, which includes stores added later), optionally an email address, and how long the link lives (24 hours, 3 days or 7 days). You get a link like `https://your-host/invite/<token>`:

- it works **once** and then shows "expired or already used";
- with an email set, only that address can use it;
- only a SHA-256 hash of the token is stored; revoke an open invitation from the list below the form;
- nothing is emailed unless you tick **Also email the link** and email is set up (`RESEND_API_KEY`, `BREVO_API_KEY` or `SMTP_URL`, plus `SMTP_FROM`) (the same settings as the digest, see [digest.md](digest.md)). Otherwise send the link yourself.

The person opening the link picks a name and a password and is signed in.

Change a member's role or stores with **Change access**; it applies from their next click (permissions are read from the database on every request). **Remove** deletes the account, ends its sessions and revokes the API tokens it created.

## Passwords, sessions, two-factor sign-in

- Passwords are hashed with **scrypt** (N = 2^16, r = 8, p = 2, the OWASP parameters; 64 MiB, about 0.2 s), with the parameters stored in the hash. At least 12 characters.
- Each browser gets its own **session**: a random token in an HttpOnly, SameSite=Lax cookie (Secure over HTTPS), stored in the database only as a SHA-256 hash, valid 30 days. Signing out deletes it, so a copied cookie stops working too. **Your account › Sign out everywhere** ends every session of your account. Changing your password ends your other sessions.
- **Two-factor sign-in** (optional, per person): **Your account › Set up two-factor sign-in** shows a setup key and an `otpauth://` link for any authenticator app (TOTP, SHA-1, 6 digits, 30 seconds). It is switched on only after a correct code. You then get ten **recovery codes**, shown once; each works once instead of a code. A code can be used only once, with one step of clock drift either way. The secret is stored encrypted with `APP_SECRET`. Turning it off or making new recovery codes asks for your password.

## Rate limits

Wrong passwords and codes are slowed down, never locked out (so nobody can lock you out by guessing):

- per client address **and** account: three free tries in 15 minutes, then 1 s, 2 s, 4 s … up to 30 s per try, one try at a time;
- per account from all addresses: ten free tries, then 0.5 s doubling up to 10 s. Each try waits on its own (no queue), so a flood of wrong passwords for your email cannot push your own try behind theirs: you wait at most 10 s. A browser that has signed in to the account before (a signed cookie, 180 days) skips this delay altogether;
- before the first account exists: per address alone, whatever email is typed;
- across the server: past 100 failures in the window every try waits 2 s more.

The same applies to two-factor codes and to the recovery page. Set `TRUST_PROXY` behind a reverse proxy so the real client address is used. The counters live in the server process (one instance).

## Audit log

**Team & audit log** lists the latest 200 entries: sign-ins (with failed ones and the email tried), sign-outs, sign-out everywhere, two-factor changes, password changes, invitations, role and access changes, removed members, stores added, renamed or deleted, currency and rate changes, and every settings change (costs, connections, digest and channels, COGS entries, other ad spend, API tokens, summary provider, theme, data deletion and customer erasure), with the person, the store, the client address and a short detail. Passwords, codes and tokens are never written. With `DATA_RETENTION_DAYS` set, older entries are deleted with the other logs.

## What each role can reach

Every check is on the server: pages, the React Server Component payloads that pages load without their layout, server actions, `/api/v1`, `/api/mcp`, the CSV exports and the CSV link. Forms are also shown switched off to analysts, but a forced submit is refused ("Your role is Analyst …"). The end-to-end tests in `e2e/v03-auth.spec.ts` sign in as an analyst who may only see one store and check that no page, RSC payload, API call or MCP call returns anything of the other store.

API tokens belong to the person who made them: a token reads at most what its creator can still see, and stops working when the creator is removed or becomes an analyst. See [api.md](api.md).
