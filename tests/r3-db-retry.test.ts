import { describe, expect, it, vi } from "vitest";

describe("getDb", () => {
  it("does not keep a failed first connection: the next call tries again", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:pw@127.0.0.1:1/none");
    vi.resetModules();
    const { getDb } = await import("@/db");
    const g = globalThis as unknown as { __dbPromise?: unknown };
    delete g.__dbPromise;
    await expect(getDb()).rejects.toThrow();
    expect(g.__dbPromise).toBeUndefined();
    await expect(getDb()).rejects.toThrow();
    expect(g.__dbPromise).toBeUndefined();
    vi.unstubAllEnvs();
  });
});
