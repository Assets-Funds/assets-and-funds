import { describe, expect, it } from "vitest";
import { initials, squareCrop } from "./avatar";

describe("squareCrop", () => {
  it("centres the square on a landscape image", () => {
    expect(squareCrop(400, 200)).toEqual({ x: 100, y: 0, side: 200 });
  });
  it("centres the square on a portrait image", () => {
    expect(squareCrop(200, 600)).toEqual({ x: 0, y: 200, side: 200 });
  });
});

describe("initials", () => {
  it("takes at most two", () => {
    expect(initials("ana maría pérez")).toBe("AM");
  });
  it("is empty for an empty name", () => {
    expect(initials("  ")).toBe("");
  });
});
