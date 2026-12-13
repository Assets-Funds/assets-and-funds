import { describe, expect, it } from "vitest";
import { fixtures } from "@/lib/mocks/client";
import { computeWeights, positionKey } from "./weights";

describe("computeWeights", () => {
  const all = fixtures.positions.items;
  const w = computeWeights(all);

  it("adds up to 100 % inside every class and every class + kind", () => {
    const total = (
      pick: "inClass" | "inKind",
      group: (p: (typeof all)[number]) => string,
    ): Map<string, number> => {
      const m = new Map<string, number>();
      for (const p of all)
        m.set(
          group(p),
          (m.get(group(p)) ?? 0) + Number(w.get(positionKey(p))?.[pick]),
        );
      return m;
    };
    for (const v of total("inClass", (p) => p.instrument.asset_class).values())
      expect(v).toBeCloseTo(1, 5);
    for (const v of total(
      "inKind",
      (p) => `${p.instrument.asset_class}/${p.instrument.kind}`,
    ).values())
      expect(v).toBeCloseTo(1, 5);
  });

  it("gives a lone position of its class 100 %", () => {
    const bond = all.find((p) => p.instrument.asset_class === "fixed-income");
    expect(w.get(bond ? positionKey(bond) : "")?.inClass).toBe("1.000000");
  });
});
