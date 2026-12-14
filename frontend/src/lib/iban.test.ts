import { describe, expect, it } from "vitest";

import { ibanView } from "./iban";

const FULL = "ES00 0000 0000 00 0000001234";
const MASKED = "ES•• •••• •••• •• ••••••1234";

describe("ibanView", () => {
  it("shows only the last four in the short view and in privacy mode", () => {
    expect(ibanView(FULL, false, false)).toEqual({
      shown: "•••• 1234",
      copy: "1234",
    });
    expect(ibanView(FULL, true, true)).toEqual({
      shown: "•••• 1234",
      copy: "1234",
    });
  });
  it("shows and copies the whole IBAN in the full view when it is complete", () => {
    expect(ibanView(FULL, true, false)).toEqual({
      shown: FULL,
      copy: "ES0000000000000000001234",
    });
  });
  it("falls back to the last four when the IBAN is masked", () => {
    expect(ibanView(MASKED, true, false)).toEqual({
      shown: MASKED,
      copy: "1234",
    });
  });
});
