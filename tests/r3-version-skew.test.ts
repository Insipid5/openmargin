import { describe, expect, it } from "vitest";
import { isConnectionProblem, isVersionSkewError, shouldReload } from "@/lib/version-skew";

describe("version skew after a deploy", () => {
  it("recognises the errors an old tab gets from a new deployment", () => {
    expect(isVersionSkewError(new Error('Failed to find Server Action "7f3a". This request might be from an older or newer deployment.'))).toBe(true);
    expect(isVersionSkewError(new Error("The router state header was sent but could not be parsed."))).toBe(true);
    expect(isVersionSkewError(Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isVersionSkewError(new Error("Server action not found."))).toBe(true);
    // Any non-action answer (proxy 502, body over the size limit): not an update, no reload.
    expect(isVersionSkewError(new Error("An unexpected response was received from the server."))).toBe(false);
    expect(isVersionSkewError(new Error("That email and password do not match an account."))).toBe(false);
    expect(isVersionSkewError(undefined)).toBe(false);
  });
  it("reloads at most once a minute, so a lasting error cannot loop", () => {
    expect(shouldReload(null, 1_000_000)).toBe(true);
    expect(shouldReload(1_000_000 - 10_000, 1_000_000)).toBe(false);
    expect(shouldReload(1_000_000 - 61_000, 1_000_000)).toBe(true);
  });
});

describe("the error a stale server action really throws in the browser", () => {
  it("UnrecognizedActionError (Next 16) counts as version skew", async () => {
    const { UnrecognizedActionError } = await import("next/dist/client/components/unrecognized-action-error");
    const err = new UnrecognizedActionError('Server Action "7f00deadbeef" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action');
    expect(isVersionSkewError(err)).toBe(true);
    expect(isVersionSkewError(new Error('Server Action "abc" was not found on the server.'))).toBe(true);
  });
});

describe("form values survive the update reload", () => {
  const entries = [
    { name: "account", type: "text", label: "Ad account ID", value: "act_42" },
    { name: "token", type: "password", label: "Access token", value: "EAAB-secret" },
    { name: "empty", type: "password", label: "Unused", value: "" },
    { name: "method", type: "hidden", label: "method", value: "client" },
    { name: "$ACTION_ID_x", type: "text", label: "", value: "x" },
    { name: "agree", type: "checkbox", label: "Agree", value: "on", checked: true },
  ];
  it("keeps plain values, never a secret's value, only its label", async () => {
    const { draftFromEntries } = await import("@/lib/form-draft");
    const d = draftFromEntries("/connections", "form:meta", entries, 1000)!;
    expect(d.fields).toEqual([
      { name: "account", label: "Ad account ID", secret: false, value: "act_42" },
      { name: "token", label: "Access token", secret: true },
      { name: "agree", label: "Agree", secret: false, value: "on", checked: true },
    ]);
    expect(JSON.stringify(d)).not.toContain("EAAB-secret");
  });
  it("a stored draft is used only on the same page and only shortly after", async () => {
    const { draftFromEntries, parseDraft } = await import("@/lib/form-draft");
    const raw = JSON.stringify(draftFromEntries("/connections", "form:meta", entries, 1000));
    expect(parseDraft(raw, "/connections", 2000)?.form).toBe("form:meta");
    expect(parseDraft(raw, "/settings", 2000)).toBeNull();
    expect(parseDraft(raw, "/connections", 1000 + 6 * 60_000)).toBeNull();
    expect(parseDraft("{broken", "/connections", 2000)).toBeNull();
    expect(parseDraft(null, "/connections", 2000)).toBeNull();
  });
});

describe("round 4: ordinary failures do not reload", () => {
  it("a 502 or an oversize upload is a connection problem, not an update", () => {
    expect(isConnectionProblem(new Error("An unexpected response was received from the server."))).toBe(true);
    expect(isConnectionProblem(new TypeError("Failed to fetch"))).toBe(true);
    expect(isConnectionProblem(new Error('Failed to find Server Action "7f3a".'))).toBe(false);
    expect(isConnectionProblem(new Error("That email and password do not match an account."))).toBe(false);
  });
  it("one-time codes are never stored, like passwords", async () => {
    const { draftFromEntries, isSecretEntry } = await import("@/lib/form-draft");
    const d = draftFromEntries(
      "/login/verify",
      "index:0",
      [
        { name: "email", type: "email", label: "Email", value: "a@b.c" },
        { name: "code", type: "text", label: "Code", value: "123456", autocomplete: "one-time-code" },
      ],
      1000,
    )!;
    expect(d.fields).toEqual([
      { name: "email", label: "Email", secret: false, value: "a@b.c" },
      { name: "code", label: "Code", secret: true },
    ]);
    expect(JSON.stringify(d)).not.toContain("123456");
    expect(isSecretEntry({ type: "text", autocomplete: "one-time-code" })).toBe(true);
    expect(isSecretEntry({ type: "text", autocomplete: "email" })).toBe(false);
  });
  it("a draft that is too old, broken or for another page is stale and gets removed", async () => {
    const { draftFromEntries, isStaleDraft } = await import("@/lib/form-draft");
    const raw = JSON.stringify(draftFromEntries("/connections", "form:meta", [{ name: "account", type: "text", label: "A", value: "1" }], 1000));
    expect(isStaleDraft(raw, "/connections", 2000)).toBe(false);
    expect(isStaleDraft(raw, "/connections", 1000 + 6 * 60_000)).toBe(true);
    expect(isStaleDraft(raw, "/settings", 2000)).toBe(true);
    expect(isStaleDraft("{broken", "/connections", 2000)).toBe(true);
    expect(isStaleDraft(null, "/connections", 2000)).toBe(false);
  });
});
