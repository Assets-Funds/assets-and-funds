import { describe, expect, it } from "vitest";
import type { Position } from "@/lib/api/generated";
import { allocationWithCashAsFixedIncome, mixByKind, valueByKind } from "./mix";

const pos = (cls: string, kind: string, eur: string): Position =>
  ({
    instrument: { asset_class: cls, kind },
    value_eur: { amount: eur, currency: "EUR" },
  }) as unknown as Position; // shortcut: only the fields mixByKind reads

describe("mixByKind", () => {
  it("splits equity and fixed income by kind with weights of the whole mix", () => {
    const groups = mixByKind([
      pos("equity", "etf", "600"),
      pos("equity", "stock", "200"),
      pos("fixed-income", "fund", "200"),
      pos("cash", "other", "999"),
    ]);
    expect(groups.map((g) => [g.key, g.weight])).toEqual([
      ["equity", "0.800000"],
      ["fixed-income", "0.200000"],
    ]);
    expect(groups[0]?.children.map((c) => [c.key, c.weight])).toEqual([
      ["etf", "0.600000"],
      ["stock", "0.200000"],
    ]);
  });

  it("returns nothing when there is no variable or fixed income", () => {
    expect(mixByKind([pos("cash", "other", "5")])).toEqual([]);
  });
});

describe("cash as renta fija", () => {
  it("adds cash to the fixed income group as its own child", () => {
    const groups = mixByKind(
      [pos("equity", "etf", "600"), pos("fixed-income", "fund", "100")],
      "300",
    );
    const fixed = groups.find((g) => g.key === "fixed-income");
    expect(fixed?.weight).toBe("0.400000");
    expect(fixed?.children.map((c) => [c.key, c.weight])).toEqual([
      ["cash", "0.300000"],
      ["fund", "0.100000"],
    ]);
  });

  it("folds cash into fixed income in the allocation", () => {
    const m = (amount: string): { amount: string; currency: string } => ({
      amount,
      currency: "EUR",
    });
    const rows = allocationWithCashAsFixedIncome([
      { asset_class: "equity", value: m("70"), weight: "0.7" },
      { asset_class: "fixed-income", value: m("10"), weight: "0.1" },
      { asset_class: "cash", value: m("20"), weight: "0.2" },
    ]);
    expect(rows.map((r) => [r.key, r.value.amount, Number(r.weight)])).toEqual([
      ["equity", "70.000000000000", 0.7],
      ["fixed-income", "30.000000000000", 0.3],
    ]);
  });
});

describe("valueByKind", () => {
  it("groups every position by kind, biggest first, ignoring asset class", () => {
    const parts = valueByKind([
      pos("equity", "stock", "100"),
      pos("fixed-income", "fund", "300"),
      pos("equity", "stock", "100"),
    ]);
    expect(parts.map((p) => p.key)).toEqual(["fund", "stock"]);
    expect(parts.map((p) => Number(p.weight))).toEqual([0.6, 0.4]);
  });
});
