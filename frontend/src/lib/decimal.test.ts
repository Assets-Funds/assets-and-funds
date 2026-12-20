import { describe, expect, it } from "vitest";
import {
  compareDecimal,
  isUnverifiedZero,
  ratio,
  sumDecimals,
  toScaled,
} from "./decimal";

describe("decimal", () => {
  it("parses and rejects", () => {
    expect(toScaled("1.5")).toBe(1_500_000_000_000n);
    expect(toScaled("-0.000000000001")).toBe(-1n);
    expect(() => toScaled("1e3")).toThrow();
  });

  it("compares numerically, not as text", () => {
    expect(["9.5", "10", "-1"].sort(compareDecimal)).toEqual([
      "-1",
      "9.5",
      "10",
    ]);
  });

  it("sums without float error", () => {
    expect(sumDecimals(["0.1", "0.2"])).toBe("0.300000000000");
    expect(sumDecimals([])).toBe("0.000000000000");
  });

  it("computes a fraction", () => {
    expect(ratio("1", "3")).toBe("0.333333");
    expect(ratio("1", "0")).toBe("0");
  });
});

describe("isUnverifiedZero", () => {
  it("treats a zero as unverified only when the provider has a problem", () => {
    expect(isUnverifiedZero("0.00", true)).toBe(true);
    expect(isUnverifiedZero("0.00", false)).toBe(false);
    expect(isUnverifiedZero("10.00", true)).toBe(false);
  });
});
