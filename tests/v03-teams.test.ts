import { describe, expect, it } from "vitest";
import { combineSeries, combineSummaries, crossRates, parseEcbDaily, rateInto, summarize, type CostSettings } from "@/lib/metrics";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/password";
import { base32Decode, base32Encode, generateRecoveryCodes, hashRecoveryCode, otpauthUrl, totpCode, useRecoveryCode, verifyTotp } from "@/lib/totp";

const FAST = { logN: 10, r: 8, p: 1 };

describe("passwords (scrypt)", () => {
  it("hashes with a salt and the parameters, and verifies only the right password", async () => {
    const a = await hashPassword("correct horse battery staple", FAST);
    const b = await hashPassword("correct horse battery staple", FAST);
    expect(a).toMatch(/^scrypt\$10\$8\$1\$[\w-]{22}\$[\w-]{43}$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("correct horse battery staple", a)).toBe(true);
    expect(await verifyPassword("correct horse battery stapl", a)).toBe(false);
    expect(await verifyPassword("anything", "plain-text-password")).toBe(false);
    expect(await verifyPassword("anything", "scrypt$40$8$1$aa$bb")).toBe(false);
  });

  it("uses the OWASP scrypt parameters by default", async () => {
    const h = await hashPassword("a long enough password");
    expect(h.startsWith("scrypt$16$8$2$")).toBe(true);
    expect(await verifyPassword("a long enough password", h)).toBe(true);
  });

  it("refuses short, repetitive or email passwords", () => {
    expect(passwordProblem("short")).toMatch(/12/);
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).toMatch(/different/);
    expect(passwordProblem("owner@example.com", { email: "owner@example.com" })).toMatch(/email/);
    expect(passwordProblem("a-perfectly-fine-passphrase")).toBeNull();
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890".
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  it("matches the RFC test vectors (last 6 digits)", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    expect(totpCode(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpCode(secret, Math.floor(1234567890 / 30))).toBe("005924");
    expect(totpCode(secret, Math.floor(2000000000 / 30))).toBe("279037");
  });

  it("accepts one step of drift, nothing further, and a code only once", () => {
    const now = 1_234_567_890_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, totpCode(secret, step), { now })).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step + 1), { now })).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, step - 2), { now })).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step), { now, lastStep: step })).toBeNull();
    expect(verifyTotp(secret, "12345", { now })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { now })).toBeNull();
  });

  it("builds an otpauth link authenticator apps read", () => {
    const url = otpauthUrl("ABC", "owner@example.com", "OpenMargin");
    expect(url).toBe("otpauth://totp/OpenMargin%3Aowner%40example.com?secret=ABC&issuer=OpenMargin&algorithm=SHA1&digits=6&period=30");
  });

  it("recovery codes are random, stored as hashes and work once", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const hashes = codes.map(hashRecoveryCode);
    expect(hashes.join()).not.toContain(codes[0]);
    const left = useRecoveryCode(hashes, codes[3]!.toUpperCase());
    expect(left).toHaveLength(9);
    expect(useRecoveryCode(left!, codes[3]!)).toBeNull();
    expect(useRecoveryCode(hashes, codes[4]!.replace("-", ""))).toHaveLength(9);
    expect(useRecoveryCode(hashes, "not a code")).toBeNull();
  });
});

describe("second-factor cookie", () => {
  it("is signed, expires and names one user", async () => {
    process.env.APP_SECRET ??= "unit-test-secret-0123456789abcdefghijklmnop";
    const { readPendingValue } = await import("@/lib/auth");
    const { createHash, createHmac } = await import("node:crypto");
    const sign = (payload: string) =>
      createHmac("sha256", createHash("sha256").update(`2fa:${process.env.APP_SECRET}`).digest())
        .update(payload)
        .digest("base64url");
    const payload = `7.${Date.now() + 60_000}.nonce`;
    expect(readPendingValue(`${payload}.${sign(payload)}`)).toBe(7);
    // Another user id under the same signature, an expired value and garbage are refused.
    expect(readPendingValue(`8.${payload.slice(2)}.${sign(payload)}`)).toBeNull();
    const old = `7.${Date.now() - 1}.nonce`;
    expect(readPendingValue(`${old}.${sign(old)}`)).toBeNull();
    expect(readPendingValue("7.1.2")).toBeNull();
    expect(readPendingValue(undefined)).toBeNull();
  });
});

const costs: CostSettings = {
  paymentFeePercent: 0,
  paymentFeeFixed: 0,
  gatewayFees: {},
  fulfilmentCostPerOrder: 0,
  shippingRates: {},
  shippingCostFromCharged: false,
  monthlyFixedCosts: 0,
};

const order = (id: string, gross: number, cogs: number, isNew = true) => ({
  id,
  day: "2026-12-01",
  customerId: id,
  isNewCustomer: isNew,
  grossSales: gross,
  discounts: 0,
  shippingCharged: 0,
  taxes: 0,
  gateway: null,
  shippingMethod: null,
  totalPrice: gross,
  cogs,
  units: 1,
});

const ad = (spend: number) => ({ day: "2026-12-01", campaignId: "c", campaignName: "c", adsetId: "a", adsetName: "a", adId: "x", adName: "x", spend, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0 });

describe("All stores: combining stores in one currency", () => {
  it("converts money with each store's rate, adds counts, and works ratios out again", () => {
    const usd = summarize([order("a", 100, 40), order("b", 100, 40, false)], [], [ad(50)], costs, 1);
    const eur = summarize([order("c", 100, 30)], [], [ad(20)], costs, 1);
    const all = combineSummaries([
      { summary: usd, rate: 1 },
      { summary: eur, rate: 1.1 },
    ]);
    expect(all.orders).toBe(3);
    expect(all.newCustomers).toBe(2);
    expect(all.netRevenue).toBeCloseTo(200 + 110);
    expect(all.cogs).toBeCloseTo(80 + 33);
    expect(all.adSpend).toBeCloseTo(50 + 22);
    expect(all.netProfit).toBeCloseTo(usd.netProfit + eur.netProfit * 1.1);
    // Ratios from the converted totals, not an average of the stores' ratios.
    expect(all.mer).toBeCloseTo(310 / 72);
    expect(all.margin).toBeCloseTo(all.netProfit / 310);
    expect(all.breakEvenRoas).toBeCloseTo(310 / (310 - 113));
    expect(all.cac).toBeCloseTo(72 / 2);
    expect(combineSummaries([]).mer).toBeNull();
  });

  it("adds daily series per day", () => {
    const s = combineSeries([
      { series: [{ day: "2026-12-01", netRevenue: 10, adSpend: 1, netProfit: 5, contributionMargin: 6, orders: 1 }], rate: 1 },
      {
        series: [
          { day: "2026-12-01", netRevenue: 10, adSpend: 2, netProfit: 4, contributionMargin: 5, orders: 2 },
          { day: "2026-11-30", netRevenue: 1, adSpend: 0, netProfit: 1, contributionMargin: 1, orders: 1 },
        ],
        rate: 2,
      },
    ]);
    expect(s.map((p) => p.day)).toEqual(["2026-11-30", "2026-12-01"]);
    expect(s[1]).toEqual({ day: "2026-12-01", netRevenue: 30, adSpend: 5, netProfit: 13, contributionMargin: 16, orders: 3 });
  });

  it("uses a rate only when it is quoted in the reporting currency", () => {
    const table = { base: "USD", rates: { EUR: 1.08, CHF: 0 } };
    expect(rateInto("USD", "USD", table)).toBe(1);
    expect(rateInto("EUR", "USD", table)).toBe(1.08);
    expect(rateInto("CHF", "USD", table)).toBeNull();
    expect(rateInto("GBP", "USD", table)).toBeNull();
    expect(rateInto("EUR", "GBP", table)).toBeNull();
  });

  it("reads the ECB daily XML and works out cross rates", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope><Cube><Cube time='2026-12-02'>
<Cube currency='USD' rate='1.0800'/><Cube currency='JPY' rate='160.10'/><Cube currency='GBP' rate='0.8400'/>
<Cube currency='CHF' rate='0.9300'/><Cube currency='SEK' rate='11.50'/></Cube></Cube></gesmes:Envelope>`;
    const { date, perEur } = parseEcbDaily(xml);
    expect(date).toBe("2026-12-02");
    expect(perEur).toMatchObject({ EUR: 1, USD: 1.08, CHF: 0.93 });
    expect(crossRates(perEur, "USD", ["USD", "EUR", "CHF", "XYZ"])).toEqual({ EUR: 1.08, CHF: 1.16129 });
    expect(crossRates(perEur, "EUR", ["USD"])).toEqual({ USD: 0.925926 });
    expect(() => parseEcbDaily("<html>maintenance</html>")).toThrow(/date/);
  });
});
