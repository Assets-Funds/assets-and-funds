import { describe, expect, it } from "vitest";
import { operacionesHref, parseOperacionesQuery } from "./query";

describe("operaciones query", () => {
  it("falls back to defaults and drops invalid values", () => {
    const q = parseOperacionesQuery({
      vista: "otra",
      desde: "ayer",
      hasta: "2026-12-31",
      estado: "x",
      orden: "drop table",
      pagina: "-3",
      entidad: "No Valido!",
    });
    expect(q).toEqual({
      vista: "ordenes",
      hasta: "2026-12-31",
      orden: "-booking_date",
      pagina: 1,
    });
  });

  it("builds short urls and resets the page when a filter changes", () => {
    const q = parseOperacionesQuery({
      vista: "movimientos",
      entidad: "santander",
      pagina: "3",
    });
    expect(q.pagina).toBe(3);
    expect(operacionesHref(q, { pagina: 4 })).toBe(
      "/operaciones?vista=movimientos&entidad=santander&pagina=4",
    );
    expect(operacionesHref(q, { orden: "-amount" })).toBe(
      "/operaciones?vista=movimientos&entidad=santander&orden=-amount",
    );
    expect(operacionesHref(parseOperacionesQuery({}))).toBe("/operaciones");
  });
});
