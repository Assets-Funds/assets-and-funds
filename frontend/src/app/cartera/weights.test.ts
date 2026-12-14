import { describe, expect, it } from "vitest";
import { fixtures } from "@/lib/mocks/client";
import { computeKindWeights, positionKey } from "./weights";

describe("computeKindWeights", () => {
  const all = fixtures.positions.items;
  const w = computeKindWeights(all);

  it("adds up to 100 % inside every product type", () => {
    const totals = new Map<string, number>();
    for (const p of all)
      totals.set(
        p.instrument.kind,
        (totals.get(p.instrument.kind) ?? 0) + Number(w.get(positionKey(p))),
      );
    for (const v of totals.values()) expect(v).toBeCloseTo(1, 5);
  });
});
