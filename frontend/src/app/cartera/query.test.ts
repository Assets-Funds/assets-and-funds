import { describe, expect, it } from "vitest";
import { carteraHref, paginate, parseCarteraQuery } from "./query";

describe("cartera query", () => {
  it("drops invalid values", () => {
    const q = parseCarteraQuery({
      clase: "bogus",
      entidad: "Bad Value!",
      orden: "evil",
      q: " ab ",
    });
    expect(q).toMatchObject({ q: "ab", orden: "-value", pagina: 1, pc: 1 });
    expect(q.clase).toBeUndefined();
    expect(q.entidad).toBeUndefined();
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

describe("pagination", () => {
  it("shows at most PAGE_SIZE rows and clamps the page", () => {
    const items = Array.from({ length: 31 }, (_, i) => i);
    expect(paginate(items, 1).rows).toHaveLength(15);
    expect(paginate(items, 3)).toMatchObject({ page: 3, pages: 3 });
    expect(paginate(items, 3).rows).toHaveLength(1);
    expect(paginate(items, 99).page).toBe(3);
    expect(paginate([], 1)).toMatchObject({ page: 1, pages: 1 });
  });

  it("keeps the page in links and resets it when a filter changes", () => {
    const q = parseCarteraQuery({ pagina: "2", pc: "3" });
    expect(q).toMatchObject({ pagina: 2, pc: 3 });
    expect(carteraHref(q)).toBe("/cartera?pagina=2&pc=3");
    expect(carteraHref(q, { q: "x" })).toBe("/cartera?q=x");
    expect(parseCarteraQuery({ pagina: "abc" }).pagina).toBe(1);
  });
});

describe("instrument and result filters", () => {
  it("round-trips and resets the page", () => {
    const q = parseCarteraQuery({
      activo: "US123",
      resultado: "perdida",
      pagina: "3",
    });
    expect(carteraHref(q)).toBe(
      "/cartera?activo=US123&resultado=perdida&pagina=3",
    );
    expect(carteraHref(q, { resultado: undefined })).toBe(
      "/cartera?activo=US123",
    );
    expect(parseCarteraQuery({ resultado: "x" }).resultado).toBeUndefined();
  });
});
