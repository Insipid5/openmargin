import { describe, expect, it } from "vitest";
import { KNOWN_DEVICE_TTL_MS, LoginThrottle, signKnownDevice, verifyKnownDevice } from "@/lib/login-throttle";

describe("per-account delay cannot push the owner out", () => {
  function clock() {
    const c = { t: 0, waits: [] as number[], now: () => c.t, sleep: async (ms: number) => void c.waits.push(ms) };
    return c;
  }

  it("200 parallel wrong passwords for the owner's email: each waits on its own, the owner waits at most the cap", async () => {
    const c = clock();
    const account = new LoginThrottle({ freeFailures: 10, baseDelayMs: 500, maxDelayMs: 10_000 }, c);
    await Promise.all(
      Array.from({ length: 200 }, async () => {
        await account.wait("owner@example.com");
        account.fail("owner@example.com");
      }),
    );
    c.waits.length = 0;
    const ownerWait = await account.wait("owner@example.com");
    // One capped delay plus at most the overall delay, never a queue of 200 attempts.
    expect(ownerWait).toBeLessThanOrEqual(10_000 + 2_000);
    expect(c.waits).toEqual([ownerWait]);
  });
});

describe("known device", () => {
  const secret = "s".repeat(40);
  it("verifies for the same account only, until it expires", () => {
    const v = signKnownDevice("Owner@Example.com", secret, 1000);
    expect(verifyKnownDevice(v, "owner@example.com", secret, 2000)).toBe(true);
    expect(verifyKnownDevice(v, "someone@example.com", secret, 2000)).toBe(false);
    expect(verifyKnownDevice(v, "owner@example.com", "x".repeat(40), 2000)).toBe(false);
    expect(verifyKnownDevice(v, "owner@example.com", secret, 1000 + KNOWN_DEVICE_TTL_MS + 1)).toBe(false);
    expect(verifyKnownDevice(undefined, "owner@example.com", secret)).toBe(false);
    expect(verifyKnownDevice("9999999999999.forged", "owner@example.com", secret)).toBe(false);
    const [exp, sig] = v.split(".");
    expect(verifyKnownDevice(`${Number(exp) + 1}.${sig}`, "owner@example.com", secret, 2000)).toBe(false);
  });
});
