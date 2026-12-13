import { describe, expect, it } from "vitest";
import { sortRows, type SortColumn } from "./sort";

type Row = { name: string | null; n: string | null; at: string };
const columns: Record<string, SortColumn<Row>> = {
  name: { kind: "text", get: (r) => r.name },
  n: { kind: "number", get: (r) => r.n },
  at: { kind: "date", get: (r) => r.at },
};
const rows: Row[] = [
  { name: "b", n: "10", at: "2026-01-02T00:00:00Z" },
  { name: "Á", n: "9.5", at: "2026-03-01T00:00:00Z" },
  { name: null, n: null, at: "2026-02-01T00:00:00Z" },
];

describe("sortRows", () => {
  it("sorts text alphabetically with accents and nulls last", () => {
    expect(sortRows(rows, "name", columns, "es-ES").map((r) => r.name)).toEqual(
      ["Á", "b", null],
    );
    expect(
      sortRows(rows, "-name", columns, "es-ES").map((r) => r.name),
    ).toEqual(["b", "Á", null]);
  });

  it("sorts numbers by value, not as text, nulls last in both directions", () => {
    expect(sortRows(rows, "-n", columns, "es-ES").map((r) => r.n)).toEqual([
      "10",
      "9.5",
      null,
    ]);
    expect(sortRows(rows, "n", columns, "es-ES").map((r) => r.n)).toEqual([
      "9.5",
      "10",
      null,
    ]);
  });

  it("sorts dates and ignores an unknown field", () => {
    expect(sortRows(rows, "-at", columns, "es-ES")[0]?.name).toBe("Á");
    expect(sortRows(rows, "zzz", columns, "es-ES")).toEqual(rows);
  });
});
