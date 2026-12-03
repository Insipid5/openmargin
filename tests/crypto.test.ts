import { describe, expect, it } from "vitest";
import { decrypt, encrypt, maskSecret, safeEqual, signSession, verifySession } from "@/lib/crypto";

const secret = "test-secret-0123456789";

describe("token encryption", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const a = encrypt("shpat_abc123", secret);
    const b = encrypt("shpat_abc123", secret);
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(a).not.toContain("shpat_abc123");
    expect(decrypt(a, secret)).toBe("shpat_abc123");
  });

  it("rejects tampering and wrong keys", () => {
    const c = encrypt("token", secret);
    const parts = c.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."), secret)).toThrow();
    expect(() => decrypt(c, "other-secret")).toThrow();
    expect(() => decrypt("garbage", secret)).toThrow(/format/);
  });
});

describe("sessions", () => {
  it("verifies signature and expiry", () => {
    const now = 1_000_000;
    const v = signSession(now + 1000, secret);
    expect(verifySession(v, secret, now)).toBe(true);
    expect(verifySession(v, secret, now + 2000)).toBe(false);
    expect(verifySession(v, "other", now)).toBe(false);
    expect(verifySession(`${now + 99999}.${v.split(".")[1]}`, secret, now)).toBe(false);
    expect(verifySession(undefined, secret, now)).toBe(false);
  });

  it("compares secrets safely and masks them", () => {
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "b")).toBe(false);
    expect(maskSecret("shpat_123456")).toBe("••••3456");
  });
});
