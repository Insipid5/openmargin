import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cronOutcome } from "@/lib/sync/sweep";

const runSync = vi.fn();
vi.mock("@/db", () => ({
  getDb: async () => ({
    select: () => ({ from: () => ({ orderBy: async () => [{ id: 1, name: "Shop" }] }) }),
  }),
}));
vi.mock("@/lib/sync", () => ({
  // The mock returns an Error to make the real call throw (vitest fails a test when a mock itself throws).
  runSync: async (...a: unknown[]) => {
    const r = await runSync(...a);
    if (r instanceof Error) throw r;
    return r;
  },
}));
vi.mock("@/lib/notify/send", () => ({ runScheduledNotifications: async () => ({ status: "not-due" }) }));
vi.mock("@/lib/fx", () => ({ scheduledFxRefresh: async () => ({ status: "off" }) }));
vi.mock("@/lib/privacy", () => ({ pruneOldData: async () => ({}), prunePixelEvents: async () => ({ deleted: 0 }) }));
vi.mock("@/lib/env", () => ({ env: { cronSecret: "cron-secret-for-tests", demo: false, pixelRetentionDays: 400 } }));

const call = async (secret = "cron-secret-for-tests") => {
  const { POST } = await import("@/app/api/cron/sync/route");
  return POST(new NextRequest("http://localhost/api/cron/sync", { method: "POST", headers: { authorization: `Bearer ${secret}` } }));
};

describe("scheduled sync answer", () => {
  it("with strict, any failing connector is a failure", () => {
    const shopifyOk = { store: 1, provider: "shopify", status: "success", records: 1 } as const;
    const metaExpired = { store: 1, provider: "meta", status: "error", records: 0, message: "expired" } as const;
    expect(cronOutcome([shopifyOk, metaExpired], true).status).toBe(500);
    expect(cronOutcome([shopifyOk], true).status).toBe(200);
  });

  it("one failing connector is a partial success, not a failure", () => {
    const shopifyOk = { store: 1, provider: "shopify", status: "success", records: 12 };
    const metaExpired = { store: 1, provider: "meta", status: "error", records: 0, message: "Error validating access token: Session has expired" };
    expect(cronOutcome([shopifyOk, metaExpired])).toEqual({ status: 200, summary: { ok: 1, failed: 1, skipped: 0, partial: true } });
    expect(cronOutcome([metaExpired]).status).toBe(500);
    expect(cronOutcome([metaExpired, { ...metaExpired, provider: "shopify" }]).status).toBe(500);
    expect(cronOutcome([]).status).toBe(200);
    expect(cronOutcome([{ ...shopifyOk, status: "skipped" }])).toEqual({ status: 200, summary: { ok: 0, failed: 0, skipped: 1, partial: false } });
  });

  beforeEach(() => runSync.mockReset());

  it("POST /api/cron/sync answers 200 with per-connector results when Meta's token expired but Shopify synced", async () => {
    runSync.mockResolvedValue([
      { provider: "shopify", status: "success", records: 40 },
      { provider: "meta", status: "error", records: 0, message: "Error validating access token: Session has expired" },
    ]);
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: 1, failed: 1, partial: true });
    expect(body.results).toEqual([
      { store: 1, provider: "shopify", status: "success", records: 40 },
      { store: 1, provider: "meta", status: "error", records: 0, message: "Error validating access token: Session has expired" },
    ]);
  });

  it("answers 500 only when every connector failed, and 401 for a wrong secret", async () => {
    runSync.mockResolvedValue([{ provider: "meta", status: "error", records: 0, message: "expired" }]);
    expect((await call()).status).toBe(500);
    runSync.mockResolvedValue(new Error("database down"));
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).results[0]).toMatchObject({ provider: "all", status: "error", message: "database down" });
    expect((await call("wrong")).status).toBe(401);
  });
});
