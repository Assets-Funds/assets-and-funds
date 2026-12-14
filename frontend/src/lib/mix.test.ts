import { describe, expect, it } from "vitest";
import type { Position } from "@/lib/api/generated";
import { allocationWithCashAsFixedIncome, valueByKind } from "./mix";

const pos = (cls: string, kind: string, eur: string): Position =>
  ({
    instrument: { asset_class: cls, kind },
    value_eur: { amount: eur, currency: "EUR" },
  }) as unknown as Position; // shortcut: only the fields mixByKind reads

describe("cash as renta fija", () => {
  it("adds cash as its own part of the kind split", () => {
    const parts = valueByKind(
      [pos("equity", "etf", "600"), pos("fixed-income", "fund", "100")],
      "300",
    );
    expect(parts.map((c) => [c.key, c.weight])).toEqual([
      ["etf", "0.600000"],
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
