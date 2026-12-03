import { describe, expect, it } from "vitest";
import { demoRefresher } from "@/lib/demo/refresh";
import { toDayKey } from "@/lib/metrics/dates";
import { DEMO_TIMEZONE } from "@/lib/demo/generate";

describe("demo refresh on a new day", () => {
  const dayOf = (d: Date) => toDayKey(d, DEMO_TIMEZONE);

  it("seeds once per demo day and again when the day changes", async () => {
    let now = new Date("2026-12-03T15:00:00Z");
    const runs: string[] = [];
    const r = demoRefresher<null>(async () => void runs.push(dayOf(now)), dayOf, () => now);
    await r.refresh(null);
    await r.refresh(null);
    expect(runs).toEqual(["2026-12-03"]);
    now = new Date("2026-12-04T04:59:00Z"); // still 3 Dec in New York
    await r.refresh(null);
    expect(runs).toHaveLength(1);
    now = new Date("2026-12-04T05:01:00Z"); // 4 Dec in New York
    await r.refresh(null);
    expect(runs).toEqual(["2026-12-03", "2026-12-04"]);
    now = new Date("2027-01-10T12:00:00Z");
    await r.refresh(null);
    expect(r.seededDay).toBe("2027-01-10");
  });

  it("shares one run between concurrent callers", async () => {
    let calls = 0;
    let finish!: () => void;
    const r = demoRefresher<null>(
      () => {
        calls += 1;
        return new Promise<void>((res) => (finish = res));
      },
      () => "2026-12-03",
    );
    const a = r.refresh(null);
    const b = r.refresh(null);
    finish();
    await Promise.all([a, b]);
    expect(calls).toBe(1);
  });

  it("retries after a failed run", async () => {
    let calls = 0;
    const r = demoRefresher<null>(async () => {
      calls += 1;
      if (calls === 1) throw new Error("db busy");
    }, () => "2026-12-03");
    await expect(r.refresh(null)).rejects.toThrow("db busy");
    await r.refresh(null);
    expect(calls).toBe(2);
    expect(r.seededDay).toBe("2026-12-03");
  });
});
