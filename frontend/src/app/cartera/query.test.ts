import { describe, expect, it } from "vitest";
import { carteraHref, parseCarteraQuery } from "./query";

describe("cartera query", () => {
  it("drops invalid values", () => {
    const q = parseCarteraQuery({
      clase: "bogus",
      entidad: "Bad Value!",
      orden: "evil",
      q: " ab ",
    });
    expect(q).toEqual({
      clase: undefined,
      entidad: undefined,
      q: "ab",
      orden: "-value_eur",
    });
  });
  it("round-trips through the URL and omits defaults", () => {
    const q = parseCarteraQuery({
      clase: "equity",
      entidad: "trading-212",
      orden: "name",
    });
    expect(carteraHref(q)).toBe(
      "/cartera?clase=equity&entidad=trading-212&orden=name",
    );
    expect(carteraHref(q, { clase: undefined, orden: "-value_eur" })).toBe(
      "/cartera?entidad=trading-212",
    );
  });
});
