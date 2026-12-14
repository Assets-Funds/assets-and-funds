import { describe, expect, it } from "vitest";
import {
  change,
  dayIndex,
  domainsClose,
  easeInOutCubic,
  interpolate,
  niceTicks,
  revealedDomain,
  sliceRange,
  smoothDomain,
  type PerformancePoint,
} from "./performance";

const points: PerformancePoint[] = Array.from({ length: 400 }, (_, i) => ({
  date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
  value: String(100 + i),
}));

describe("performance", () => {
  it("slices a range keeping the day before its first one", () => {
    expect(sliceRange(points, "1w")).toHaveLength(8);
    expect(sliceRange(points, "1y")).toHaveLength(366);
    expect(sliceRange(points, "all")).toHaveLength(400);
  });

  it("slices a sparse series by date", () => {
    const monthly = ["2026-01-31", "2026-02-28", "2026-03-31"].map((date) => ({
      date,
      value: "1",
    }));
    expect(sliceRange(monthly, "1m")).toHaveLength(2);
    expect(sliceRange(monthly, "1w")).toHaveLength(2);
  });

  it("eases from 0 to 1", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
  });

  it("maps the tip position to a day and a value", () => {
    expect(dayIndex(0, 10)).toBe(0);
    expect(dayIndex(3.7, 10)).toBe(3);
    expect(dayIndex(99, 10)).toBe(9);
    expect(interpolate([10, 20, 40], 1.5)).toBe(30);
    expect(interpolate([10, 20, 40], 2)).toBe(40);
  });

  it("fits only the revealed days and never collapses", () => {
    const d = revealedDomain([100, 100, 100, 200], 2);
    expect(d.min).toBeLessThan(100);
    expect(d.max).toBeLessThan(200); // 200 is not revealed yet
    expect(revealedDomain([100, 100, 100, 200], 3).max).toBeGreaterThan(200);
  });

  it("moves a domain towards its target", () => {
    const a = { min: 0, max: 10 };
    const b = { min: 10, max: 20 };
    const mid = smoothDomain(a, b, 300);
    expect(mid.min).toBeGreaterThan(0);
    expect(mid.min).toBeLessThan(10);
    expect(domainsClose(smoothDomain(a, b, 10_000), b)).toBe(true);
  });

  it("picks round ticks inside the domain", () => {
    expect(niceTicks({ min: 0, max: 100 })).toEqual([0, 25, 50, 75, 100]);
    const t = niceTicks({ min: 98_000, max: 112_500 });
    expect(t.every((v) => v >= 98_000 && v <= 112_500)).toBe(true);
    expect(t.length).toBeGreaterThanOrEqual(3);
  });

  it("computes the change without floats", () => {
    expect(change("1000.10", "1100.20")).toEqual({
      amount: "100.100000000000",
      percent: "0.100089",
    });
    expect(change("200", "150").percent).toBe("-0.250000");
    expect(change("0", "5").percent).toBeNull();
  });
});
