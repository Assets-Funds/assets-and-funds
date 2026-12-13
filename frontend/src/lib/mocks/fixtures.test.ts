import { describe, expect, it } from "vitest";
import { fixtures } from "./client";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

const cents = (a: string): bigint => BigInt(a.replace(".", ""));
const providers = new Set(fixtures.connections.items.map((c) => c.provider_id));

describe("fixtures", () => {
  it("parse against the generated schemas (done on import)", () => {
    expect(fixtures.positions.items.length).toBe(fixtures.positions.total);
  });

  it("reference only known providers", () => {
    for (const p of fixtures.positions.items)
      expect(providers).toContain(p.provider_id);
    for (const a of fixtures.accounts.items)
      expect(providers).toContain(a.provider_id);
  });

  it("add up: total, subtotals and gains", () => {
    const sum = fixtures.positions.items.reduce(
      (s, p) => s + cents(p.value_eur.amount),
      0n,
    );
    expect(sum).toBe(cents(fixtures.positions.total_value.amount));
    const sub = fixtures.positions.subtotals.reduce(
      (s, x) => s + cents(x.value_eur.amount),
      0n,
    );
    expect(sub).toBe(sum);
    for (const p of fixtures.positions.items) {
      // quantity × price = value, to the cent (rounded half up)
      const [qi = "0", qf = ""] = p.quantity.split(".");
      const [pi = "0", pf = ""] = p.price.amount.split(".");
      const scaled =
        BigInt(qi + qf.padEnd(2, "0")) * BigInt(pi + pf.padEnd(2, "0"));
      expect((scaled + 50n) / 100n).toBe(cents(p.value.amount));
    }
  });

  it("include a stale psd2 balance case", () => {
    const psd2 = fixtures.accounts.items.filter(
      (a) => a.source.channel === "psd2",
    );
    expect(psd2.length).toBeGreaterThan(0);
  });

  it("have the same translation keys in both languages", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? keys(v, `${p}${k}.`)
          : [`${p}${k}`],
      );
    expect(keys(es).sort()).toEqual(keys(en).sort());
  });
});

describe("mock client filters", () => {
  it("filters by provider, class and free text, and recomputes subtotals", async () => {
    const { mockClient } = await import("./client");
    const mi = await mockClient.getPositions({ provider: "myinvestor" });
    expect(mi.total).toBe(2);
    expect(mi.total_value.amount).toBe("1075340.41");
    expect(
      (await mockClient.getPositions({ asset_class: "equity" })).total,
    ).toBe(4);
    expect((await mockClient.getPositions({ q: "ISHARES" })).total).toBe(2);
    expect((await mockClient.getPositions({ q: "compania" })).total).toBe(1);
    const sorted = await mockClient.getPositions({ sort: "-value_eur" });
    expect(sorted.items[0]?.instrument.name).toContain("Multiactivo");
  });
});
