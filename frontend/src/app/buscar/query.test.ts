import { describe, expect, it } from "vitest";
import { parseBuscarQuery } from "./query";

describe("parseBuscarQuery", () => {
  it("trims, takes the first value and drops oversize text", () => {
    expect(parseBuscarQuery({ q: "  ishares " })).toBe("ishares");
    expect(parseBuscarQuery({ q: ["a", "b"] })).toBe("a");
    expect(parseBuscarQuery({})).toBe("");
    expect(parseBuscarQuery({ q: "x".repeat(101) })).toBe("");
  });
});
