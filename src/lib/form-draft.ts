/*
 * Keeps what the user typed in a form across the one reload that follows an app update (version skew).
 *
 * Every form submit is remembered in memory (never stored). Only when the submit fails because the tab
 * belongs to an older deployment is the draft written to sessionStorage, the page reloads, and the
 * fields are filled in again. Secrets (password fields and one-time codes) are never stored: the user
 * is asked to type them again instead of losing them silently. A draft that is too old or belongs to
 * another page is deleted when it is found.
 */

export const DRAFT_KEY = "openmargin-form-draft";
/** A draft older than this is ignored (the reload happens within a second). */
const MAX_AGE_MS = 5 * 60_000;

export type DraftField = { name: string; label: string; secret: boolean; value?: string; checked?: boolean };
export type FormDraft = { path: string; form: string; at: number; fields: DraftField[] };

type Entry = { name: string; type: string; label: string; value: string; checked?: boolean; autocomplete?: string };

/** Password fields and one-time codes (sign-in and two-factor codes) are secrets: never written to storage. */
export function isSecretEntry(e: Pick<Entry, "type" | "autocomplete">): boolean {
  if (e.type === "password") return true;
  const ac = (e.autocomplete ?? "").toLowerCase().split(/\s+/);
  return ac.includes("one-time-code") || ac.includes("current-password") || ac.includes("new-password");
}

const SKIP_TYPES = new Set(["hidden", "file", "submit", "button", "reset", "image"]);

/** Builds the draft from the form's fields: secrets keep only their label, and only if something was typed. */
export function draftFromEntries(path: string, form: string, entries: Entry[], at = Date.now()): FormDraft | null {
  const fields: DraftField[] = [];
  for (const e of entries) {
    if (!e.name || e.name.startsWith("$") || SKIP_TYPES.has(e.type)) continue;
    if (isSecretEntry(e)) {
      if (e.value !== "") fields.push({ name: e.name, label: e.label, secret: true });
    } else if (e.type === "checkbox" || e.type === "radio") {
      fields.push({ name: e.name, label: e.label, secret: false, value: e.value, checked: Boolean(e.checked) });
    } else if (e.value !== "") {
      fields.push({ name: e.name, label: e.label, secret: false, value: e.value });
    }
  }
  return fields.length ? { path, form, at, fields } : null;
}

/** Reads a stored draft; null when missing, broken, too old or for another page. */
export function parseDraft(raw: string | null, path: string, now = Date.now()): FormDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as FormDraft;
    if (!d || d.path !== path || !Array.isArray(d.fields) || typeof d.form !== "string") return null;
    if (!Number.isFinite(d.at) || now - d.at > MAX_AGE_MS || now < d.at - 60_000) return null;
    return d;
  } catch {
    return null;
  }
}

/* ---------- Browser side ---------- */

let lastSubmitted: FormDraft | null = null;
let listening = false;

function formKey(form: HTMLFormElement): string {
  const named = form.dataset.form;
  if (named) return `form:${named}`;
  return `index:${Array.from(document.forms).indexOf(form)}`;
}

function findForm(key: string): HTMLFormElement | null {
  if (key.startsWith("form:")) return document.querySelector<HTMLFormElement>(`form[data-form="${CSS.escape(key.slice(5))}"]`);
  const i = Number(key.slice(6));
  return Number.isInteger(i) ? (document.forms.item(i) as HTMLFormElement | null) : null;
}

function labelOf(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const byFor = el.id ? el.form?.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  return (byFor?.textContent ?? el.getAttribute("aria-label") ?? el.name).trim() || el.name;
}

function snapshot(form: HTMLFormElement): FormDraft | null {
  const entries: Entry[] = [];
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    const type = el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase();
    entries.push({
      name: el.name,
      type,
      label: labelOf(el),
      value: el.value,
      checked: el instanceof HTMLInputElement ? el.checked : undefined,
      autocomplete: el.getAttribute("autocomplete") ?? undefined,
    });
  }
  return draftFromEntries(location.pathname, formKey(form), entries);
}

/** Remembers each submitted form in memory, so a version-skew reload can keep what was typed. */
export function watchFormSubmits() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener(
    "submit",
    (e) => {
      if (e.target instanceof HTMLFormElement) lastSubmitted = snapshot(e.target);
    },
    true,
  );
}

/** Called just before a version-skew reload: keeps the last submitted form's values for the next page. */
export function saveDraftForReload() {
  if (!lastSubmitted || lastSubmitted.path !== location.pathname) return;
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(lastSubmitted));
  } catch {
    /* storage blocked: the values are lost, the reload still happens */
  }
}

/** True when a stored draft can never be used again (broken or too old), so it should be deleted. */
export function isStaleDraft(raw: string | null, path: string, now = Date.now()): boolean {
  if (!raw) return false;
  return parseDraft(raw, path, now) === null;
}

/**
 * The draft waiting for this page, if any (does not remove a usable one). A draft that is broken,
 * too old or for another page is removed: drafts are written only for the page that reloads.
 */
export function pendingDraft(): FormDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (isStaleDraft(raw, location.pathname)) sessionStorage.removeItem(DRAFT_KEY);
    return parseDraft(raw, location.pathname);
  } catch {
    return null;
  }
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Fills the draft back into its form once the form is on the page (it may open a moment later).
 * Resolves with the labels of the secrets that have to be pasted again ([] when nothing was lost),
 * or null when there was no draft or its form never appeared.
 */
export function restoreDraft(timeoutMs = 4000): Promise<{ secrets: string[] } | null> {
  const draft = pendingDraft();
  if (!draft) return Promise.resolve(null);
  return new Promise((resolve) => {
    const started = Date.now();
    const attempt = () => {
      const form = findForm(draft.form);
      if (!form) {
        if (Date.now() - started > timeoutMs) {
          try {
            sessionStorage.removeItem(DRAFT_KEY);
          } catch {
            /* ignore */
          }
          return resolve(null);
        }
        return void setTimeout(attempt, 100);
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      for (const f of draft.fields) {
        if (f.secret) continue;
        const named = form.elements.namedItem(f.name);
        const list = named instanceof RadioNodeList ? Array.from(named) : named ? [named] : [];
        for (const el of list) {
          if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
            if (el.value === f.value && el.checked !== f.checked) el.click();
          } else if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) && !el.disabled) {
            if (el.value !== f.value) setValue(el, f.value ?? "");
          }
        }
      }
      const secrets = draft.fields.filter((f) => f.secret).map((f) => f.label);
      const firstSecret = draft.fields.find((f) => f.secret);
      const target = firstSecret ? form.elements.namedItem(firstSecret.name) : null;
      if (target instanceof HTMLInputElement) target.focus();
      form.setAttribute("data-draft-restored", "");
      resolve({ secrets });
    };
    attempt();
  });
}
