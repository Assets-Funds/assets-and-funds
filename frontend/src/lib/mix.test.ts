import { describe, expect, it } from "vitest";
import type { Position } from "@/lib/api/generated";
import { mixByKind } from "./mix";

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
