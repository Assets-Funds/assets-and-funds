import { describe, expect, it } from "vitest";

import { ibanView } from "./iban";

describe("ibanView", () => {
  it("keeps only the last four, whether the IBAN is masked or complete", () => {
    const expected = { shown: "•••• 1234", copy: "1234" };
    expect(ibanView("ES•• •••• •••• •• ••••••1234")).toEqual(expected);
    expect(ibanView("ES00 0000 0000 00 0000001234")).toEqual(expected);
  });
});
