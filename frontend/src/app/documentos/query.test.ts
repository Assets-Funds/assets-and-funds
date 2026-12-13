import { describe, expect, it } from "vitest";
import { documentosHref, parseDocumentosQuery } from "./query";

describe("documentos query", () => {
  it("drops invalid values", () => {
    expect(
      parseDocumentosQuery({
        tipo: "x",
        entidad: "No!",
        orden: "z",
        pagina: "0",
      }),
    ).toEqual({ orden: "-created_at", pagina: 1 });
  });

  it("builds short urls", () => {
    const q = parseDocumentosQuery({ tipo: "statement", pagina: "2" });
    expect(documentosHref(q, { pagina: 3 })).toBe(
      "/documentos?tipo=statement&pagina=3",
    );
    expect(documentosHref(q, { orden: "created_at" })).toBe(
      "/documentos?tipo=statement&orden=created_at",
    );
    expect(documentosHref(parseDocumentosQuery({}))).toBe("/documentos");
  });
});
