import { describe, expect, it } from "vitest";
import { applyTokenEdit, maskToken, normalizeToken } from "./token-field";

describe("normalizeToken", () => {
  it("keeps a bare token", () => {
    expect(normalizeToken("eyJabc.def")).toBe("eyJabc.def");
  });

  it("drops the Bearer prefix in any case", () => {
    expect(normalizeToken("  bearer   eyJabc")).toBe("eyJabc");
    expect(normalizeToken("Bearer eyJabc")).toBe("eyJabc");
  });

  it("drops spaces and line breaks picked up while copying", () => {
    expect(normalizeToken(" eyJ ab\nc\t")).toBe("eyJabc");
  });
});

describe("maskToken", () => {
  it("shows the first five characters and squares for the rest", () => {
    expect(maskToken("eyJhbGciOi")).toBe("eyJhb▪▪▪▪▪");
  });

  it("leaves a short token readable", () => {
    expect(maskToken("eyJ")).toBe("eyJ");
  });
});

describe("applyTokenEdit", () => {
  it("normalizes a pasted Bearer token into an empty field", () => {
    expect(applyTokenEdit("", "", "Bearer eyJhbGciOi")).toBe("eyJhbGciOi");
  });

  it("appends a typed character to the hidden part", () => {
    const token = "eyJhbGc";
    expect(
      applyTokenEdit(token, maskToken(token), `${maskToken(token)}X`),
    ).toBe("eyJhbGcX");
  });

  it("deletes the hidden character under the caret", () => {
    const token = "eyJhbGc";
    expect(applyTokenEdit(token, maskToken(token), "eyJhb▪")).toBe("eyJhbG");
  });

  it("replaces everything when a new token is pasted over a selection", () => {
    const token = "eyJold";
    expect(applyTokenEdit(token, maskToken(token), "eyJnew")).toBe("eyJnew");
  });
});
