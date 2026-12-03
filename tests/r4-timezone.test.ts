import { describe, expect, it } from "vitest";
import { dayBoundaryDiff, offsetMinutes } from "@/lib/timezone-diff";

const NOW = new Date("2026-12-03T12:00:00Z");

describe("time zones are compared by their offsets, not their names", () => {
  it("Europe/Luxembourg and Europe/Belgrade have the same days all year (DST included): no warning", () => {
    expect(dayBoundaryDiff("Europe/Luxembourg", "Europe/Belgrade", NOW)).toEqual({ differs: false, maxHours: 0, days: 0 });
    expect(dayBoundaryDiff("Europe/Berlin", "Europe/Paris", NOW).differs).toBe(false);
  });
  it("America/New_York and Europe/Belgrade start their days 6 hours apart (5 for a few weeks around DST changes)", () => {
    const d = dayBoundaryDiff("America/New_York", "Europe/Belgrade", NOW);
    expect(d.differs).toBe(true);
    expect(d.maxHours).toBe(6);
    expect(d.days).toBeGreaterThan(390);
  });
  it("zones that share winter time but switch daylight saving on other dates differ only on those days", () => {
    // London and Lisbon: same rules. Europe/London vs Africa/Casablanca differ in Ramadan periods; use a clear case:
    const d = dayBoundaryDiff("Europe/London", "Atlantic/Reykjavik", NOW);
    expect(d.differs).toBe(true);
    expect(d.maxHours).toBe(1);
    expect(d.days).toBeLessThan(250);
  });
  it("offsets include daylight saving", () => {
    expect(offsetMinutes("Europe/Belgrade", new Date("2026-01-15T12:00:00Z"))).toBe(60);
    expect(offsetMinutes("Europe/Belgrade", new Date("2026-07-15T12:00:00Z"))).toBe(120);
    expect(offsetMinutes("America/New_York", new Date("2026-01-15T12:00:00Z"))).toBe(-300);
  });
  it("an unknown zone counts as different", () => {
    expect(dayBoundaryDiff("Mars/Olympus", "Europe/Belgrade", NOW).differs).toBe(true);
  });
});
