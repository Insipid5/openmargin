import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { amount, receiptDay } from "@/lib/format";
import { CHART_STYLE, isThemeId, isThemeMode, THEME_IDS, THEMES } from "@/themes/registry";
import { slotsFor } from "@/themes/slots";
import { tillSlots } from "@/themes/till/slots";
import { ringArcs, ringValue } from "@/themes/halo/geometry";
import { dialMax, ledColumns, ledLevel } from "@/themes/meter/instruments";
import { segments } from "@/themes/meter/overview-hero";

const tokens = (id: string) => readFileSync(path.join(__dirname, "../src/themes/tokens", `${id}.css`), "utf8");

/** Every --token named in the contract comment of base.css. */
function contract(): string[] {
  const head = tokens("base").split("*/")[0]!;
  const names = new Set<string>();
  for (const line of head.split("\n")) {
    if (!/^\s\*\s+(Surfaces|Text|Meaning|Actions|Navigation|Paper|Charts|Type|Labels|Shape|Material)\b/.test(line)) continue;
    for (const m of line.matchAll(/--[a-z0-9-]+/g)) names.add(m[0]);
  }
  for (const motion of ["--ease-out", "--dur-fast", "--dur-med", "--dur-print"]) names.delete(motion);
  return [...names];
}

describe("theme registry", () => {
  it("knows its themes and modes", () => {
    expect(THEME_IDS).toEqual(["till", "halo", "meter"]);
    for (const id of THEME_IDS) {
      expect(THEMES[id].id).toBe(id);
      expect(CHART_STYLE[id]).toBeDefined();
    }
    expect(isThemeId("till")).toBe(true);
    expect(isThemeId("nope")).toBe(false);
    expect(isThemeId(undefined)).toBe(false);
    expect(isThemeMode("system")).toBe(true);
    expect(isThemeMode("sepia")).toBe(false);
  });

  it("every theme sets every token in the contract", () => {
    const names = contract();
    expect(names.length).toBeGreaterThan(50);
    for (const id of THEME_IDS) {
      const css = tokens(id);
      expect(css).toContain(`[data-theme="${id}"]`);
      const missing = names.filter((n) => !new RegExp(`\\s${n}:`).test(css));
      expect(missing, `${id} is missing ${missing.join(", ")}`).toEqual([]);
    }
  });

  it("themes without their own slots fall back to Till's", () => {
    for (const id of THEME_IDS) {
      const slots = slotsFor(id);
      for (const key of Object.keys(tillSlots) as (keyof typeof tillSlots)[]) expect(slots[key], `${id}.${key}`).toBeTypeOf("function");
    }
    expect(slotsFor("till")).toEqual(tillSlots);
  });

  it("complete themes draw every signature slot themselves", () => {
    for (const id of THEME_IDS) {
      if (!THEMES[id].complete || id === "till") continue;
      const slots = slotsFor(id);
      for (const key of Object.keys(tillSlots) as (keyof typeof tillSlots)[]) expect(slots[key], `${id}.${key}`).not.toBe(tillSlots[key]);
    }
    expect(THEMES.halo.complete && THEMES.meter.complete).toBe(true);
  });
});

describe("receipt formatting", () => {
  it("prints figures without a currency sign, with a real minus and no negative zero", () => {
    expect(amount(165183)).toBe("165,183.00");
    expect(amount(-1434.5)).toBe("−1,434.50");
    expect(amount(-0.001)).toBe("0.00");
    expect(amount(-0.4, { cents: false })).toBe("0");
    expect(amount(null)).toBe("—");
    expect(receiptDay("2026-11-03")).toBe("NOV 03 2026");
    expect(receiptDay("2026-12-02", false)).toBe("DEC 02");
  });
});

describe("halo ring", () => {
  const costs = [63307, 16512, 6509, 51056, 12138];
  it("carves every cost out of revenue and leaves profit lit", () => {
    const r = ringArcs(165183, costs);
    expect(r.profit).toBeCloseTo(15661 / 165183, 6);
    expect(r.loss).toBe(0);
    expect(r.segs[0]!.end).toBe(1);
    for (let i = 1; i < r.segs.length; i++) expect(r.segs[i]!.end).toBeCloseTo(r.segs[i - 1]!.start, 9);
    expect(r.segs.at(-1)!.start).toBeCloseTo(r.profit, 9);
  });
  it("starts as a full revenue circle and counts down to profit", () => {
    expect(ringArcs(165183, costs, 0).profit).toBe(1);
    expect(ringValue(165183, costs, 0)).toBe(165183);
    expect(ringValue(165183, costs, 1)).toBeCloseTo(15661, 6);
    expect(ringValue(165183, costs, 0.5)).toBeLessThan(165183);
  });
  it("fills the circle with costs and reports the overshoot on a loss", () => {
    const r = ringArcs(100, [80, 40]);
    expect(r.profit).toBe(0);
    expect(r.loss).toBeCloseTo(0.2, 9);
    expect(r.segs.at(-1)!.start).toBeCloseTo(0, 9);
  });
  it("draws nothing without revenue and ignores negative costs", () => {
    expect(ringArcs(0, [10]).profit).toBe(0);
    expect(ringArcs(100, [-5, 50]).profit).toBeCloseTo(0.5, 9);
  });
});

describe("meter instruments", () => {
  it("splits the where-it-went strip into exactly 100 segments", () => {
    const s = segments([63307, 16512, 6509, 51056, 12138, 15661]);
    expect(s.reduce((a, b) => a + b, 0)).toBe(100);
    expect(s[0]).toBe(38);
    expect(segments([0, 0])).toEqual([0, 0]);
  });
  it("keeps the LED matrix to at most 45 columns and sums grouped days", () => {
    const days = Array.from({ length: 90 }, (_, i) => ({ day: `d${i}`, netProfit: 10 }));
    const cols = ledColumns(days);
    expect(cols.length).toBeLessThanOrEqual(45);
    expect(cols.reduce((n, c) => n + c.value, 0)).toBe(900);
    expect(ledColumns(days.slice(0, 30))).toHaveLength(30);
    expect(ledLevel(-5, 100, 6)).toBe(0);
    expect(ledLevel(1, 100, 6)).toBe(1);
    expect(ledLevel(100, 100, 6)).toBe(6);
  });
  it("picks a dial scale above both MER and break-even", () => {
    expect(dialMax(3.24, 2.1)).toBe(6);
    expect(dialMax(8, 2)).toBe(10);
    expect(dialMax(12, 2)).toBe(15);
    expect(dialMax(null, null)).toBe(6);
  });
});
