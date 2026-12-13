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
      orden: "-value",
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
    expect(carteraHref(q, { clase: undefined, orden: "-value" })).toBe(
      "/cartera?entidad=trading-212",
    );
  });

  it("keeps a valid kind and drops an unknown one", () => {
    expect(parseCarteraQuery({ tipo: "etf" }).tipo).toBe("etf");
    expect(parseCarteraQuery({ tipo: "bond" }).tipo).toBeUndefined();
    expect(carteraHref(parseCarteraQuery({ tipo: "fund" }))).toBe(
      "/cartera?tipo=fund",
    );
  });

  it("accepts every sortable field in both directions, per table", () => {
    const q = parseCarteraQuery({ orden: "provider", cuentas: "-rate" });
    expect(q.orden).toBe("provider");
    expect(q.cuentas).toBe("-rate");
    expect(parseCarteraQuery({ orden: "-as_of" }).orden).toBe("-as_of");
    expect(parseCarteraQuery({ cuentas: "-weight" }).cuentas).toBeUndefined();
    expect(carteraHref(q)).toBe("/cartera?orden=provider&cuentas=-rate");
  });
});
