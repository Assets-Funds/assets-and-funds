import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  EstimateFields,
  readValueText,
  type EstimateFormLabels,
  type EstimateType,
} from "./estimate-form";

vi.mock("@/app/perfil/actions", () => ({
  restoreValue: vi.fn(),
  saveValue: vi.fn(),
}));

const names = {
  kind: "Type",
  amount: "Amount",
  frequency: "Frequency",
  basis: "Basis",
  treatment: "Treatment",
  remaining_principal: "Principal",
  principal_as_of: "As of",
  interest_rate: "Rate",
  end_date: "End",
};
const labels: EstimateFormLabels = {
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  saved: "Saved",
  failed: "Failed",
  rejected: "Rejected",
  fields: names,
  errors: names,
  options: { kind: [], frequency: [], basis: [], treatment: [] },
};
const values = {
  kind: "bill",
  amount: "1,00",
  frequency: "monthly",
  basis: "",
  treatment: "count",
  remaining_principal: "",
  principal_as_of: "2026-12-30",
  interest_rate: "",
  end_date: "",
};

const fields = (type: EstimateType, kind: string): string[] =>
  Object.keys(names).filter((name) =>
    renderToStaticMarkup(
      <EstimateFields
        id="row"
        type={type}
        values={{ ...values, kind }}
        currency="EUR"
        today="2026-12-30"
        labels={labels}
        invalid={new Set()}
      />,
      // a segmented control names its group instead of a single control
    ).match(new RegExp(`(for="row-${name}"|id="row-${name}-label")`)),
  );

describe("estimate fields", () => {
  it.each([
    ["income", "base-salary", ["amount", "frequency", "basis"]],
    ["expense", "bill", ["kind", "amount", "frequency", "treatment"]],
    ["expense", "loan", Object.keys(names).filter((n) => n !== "basis")],
    ["other", "other-spending", ["amount", "frequency"]],
  ] as const)("EstimateFields_%s_%s_shows_its_fields", (type, kind, shown) => {
    expect(fields(type, kind)).toEqual(shown);
  });
});

describe("readValueText", () => {
  const form = (entries: Record<string, string>): FormData => {
    const data = new FormData();
    for (const [name, value] of Object.entries(entries)) data.set(name, value);
    return data;
  };

  it.each([
    ["", "2026-12-30", ""],
    ["", "2026-12-01", "2026-12-01"],
    ["100", "2026-12-30", "2026-12-30"],
  ])(
    "readValueText_principal_%j_dated_%s_sends_%j",
    (principal, asOf, sent) => {
      const text = readValueText(
        form({ remaining_principal: principal, principal_as_of: asOf }),
        "loan",
        "2026-12-30",
      );

      expect(text.principal_as_of).toBe(sent);
      expect(text.kind).toBe("loan");
    },
  );
});
