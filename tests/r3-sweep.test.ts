import { describe, expect, it } from "vitest";
import { forEachLimited } from "@/lib/sync/sweep";

describe("cron sweep", () => {
  it("runs stores in parallel up to the limit and keeps their order", async () => {
    let running = 0;
    let peak = 0;
    const out = await forEachLimited([1, 2, 3, 4, 5, 6, 7], 3, 1000, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 10));
      running -= 1;
      return n * 2;
    });
    expect(peak).toBe(3);
    expect(out.map((r) => (r.ok ? r.value : null))).toEqual([2, 4, 6, 8, 10, 12, 14]);
  });

  it("a slow or failing store does not hold up or break the others", async () => {
    const out = await forEachLimited(["slow", "bad", "ok"], 2, 50, async (s) => {
      if (s === "slow") await new Promise((r) => setTimeout(r, 500));
      if (s === "bad") throw new Error("Shopify said no");
      return s;
    });
    expect(out[0]).toMatchObject({ ok: false, error: expect.stringContaining("Timed out") });
    expect(out[1]).toEqual({ ok: false, error: "Shopify said no" });
    expect(out[2]).toEqual({ ok: true, value: "ok" });
  });
});
