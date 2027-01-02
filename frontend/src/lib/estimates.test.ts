import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ExpenseBreakdown, ExpenseConcept } from "@/lib/api/generated";
import {
  fractionToPercent,
  conceptPlace,
  groupExpenses,
  needsReview,
  rowsToReview,
  parseDecimalInput,
  parsePersonalForm,
  parseValueForm,
  percentToFraction,
  type PersonalFormText,
  type ValueFormText,
  prefillValueForm,
  treatmentText,
} from "./estimates";
import { PROVINCES } from "./provinces";

const TODAY = "2026-12-13";
const personal = (text: Partial<PersonalFormText>) => ({
  age: "",
  province: "",
  city: "",
  deduction_rate: "",
  ...text,
});
const current = { label: "Luz Ejemplo", currency: "EUR" };
const value = (text: Partial<ValueFormText>) => ({
  kind: "bill",
  amount: "65",
  frequency: "monthly",
  ...text,
});
const parseValue = (text: Partial<ValueFormText>) =>
  parseValueForm(value(text), "es-ES", current, TODAY);
const invalid = (...fields: string[]) => ({ ok: false, fields });

describe("parseDecimalInput", () => {
  it.each([
    ["es-ES", "1.234,56", "1234.56"],
    ["es-ES", "1234,5", "1234.5"],
    ["es-ES", "1.234.567", "1234567"],
    ["es-ES", " 007 ", "7"],
    ["es-ES", "0", "0"],
    ["en-GB", "1,234.56", "1234.56"],
    ["en-GB", "1234.5", "1234.5"],
  ] as const)("reads %s %j", (locale, text, expected) => {
    expect(parseDecimalInput(text, locale)).toBe(expected);
  });

  it.each([
    ["es-ES", ""],
    ["es-ES", "1.23"],
    ["es-ES", "0.215"],
    ["es-ES", "12.34,5"],
    ["es-ES", "1,234.5"],
    ["es-ES", "-3"],
    ["es-ES", "1,"],
    ["es-ES", "1e3"],
    ["en-GB", "1,23"],
    ["en-GB", "1.234,5"],
  ] as const)("rejects %s %j", (locale, text) => {
    expect(parseDecimalInput(text, locale)).toBeNull();
  });
});

describe("percentages", () => {
  it.each([
    ["es-ES", "21,5", "0.215"],
    ["en-GB", "21.5", "0.215"],
    ["es-ES", "0", "0"],
    ["es-ES", "3,125", "0.03125"],
    ["es-ES", "60", "0.6"],
    ["es-ES", "100", "1"],
    ["es-ES", "0,05", "0.0005"],
  ] as const)("round trips %s %s", (locale, percent, fraction) => {
    expect(percentToFraction(percent, locale)).toBe(fraction);
    expect(fractionToPercent(fraction, locale)).toBe(percent);
  });

  it("drops the trailing zeros of a stored rate", () => {
    expect(fractionToPercent("0.2150", "es-ES")).toBe("21,5");
  });
});

describe("parsePersonalForm", () => {
  const parse = (text: Partial<PersonalFormText>, stored = {}) =>
    parsePersonalForm(personal(text), "es-ES", stored, TODAY);

  it("derives the community and dates a new age", () => {
    const result = parse({
      age: "34",
      province: "28",
      city: " Madrid ",
      deduction_rate: "21,5",
    });

    expect(result).toEqual({
      ok: true,
      input: {
        age: 34,
        age_as_of: TODAY,
        community: "13",
        province: "28",
        city: "Madrid",
        deduction_rate: "0.215",
      },
    });
  });

  it("keeps the date of an unchanged age and renews a changed one", () => {
    const stored = { age: 34, age_as_of: "2025-03-01" };

    expect(parse({ age: "34" }, stored)).toMatchObject({
      input: { age_as_of: "2025-03-01" },
    });
    expect(parse({ age: "35" }, stored)).toMatchObject({
      input: { age_as_of: TODAY },
    });
  });

  it("clears every blank field, and keeps zero as a value", () => {
    expect(parse({})).toMatchObject({
      input: { age: null, age_as_of: null, deduction_rate: null },
    });
    expect(parse({ age: "0", deduction_rate: "0" })).toMatchObject({
      input: { age: 0, deduction_rate: "0" },
    });
  });

  it.each([
    [{ age: "121" }, "age"],
    [{ age: "3,5" }, "age"],
    [{ province: "99" }, "province"],
    [{ city: "Madrid" }, "province"],
    [{ province: "28", city: "x".repeat(101) }, "city"],
    [{ deduction_rate: "60,01" }, "deduction_rate"],
    [{ deduction_rate: "21,555" }, "deduction_rate"],
    [{ deduction_rate: "21.5" }, "deduction_rate"],
  ])("rejects %j", (text, field) => {
    expect(parse(text)).toEqual(invalid(field));
  });

  it("accepts the limits", () => {
    const result = parse({ age: "120", deduction_rate: "60" });

    expect(result).toMatchObject({ ok: true });
  });
});

describe("parseValueForm", () => {
  it("keeps label and currency and sends no basis for an expense", () => {
    const result = parseValue({ amount: "1.065,50", basis: "net" });

    expect(result).toEqual({
      ok: true,
      input: {
        kind: "bill",
        label: "Luz Ejemplo",
        amount: "1065.50",
        currency: "EUR",
        frequency: "monthly",
        treatment: "count",
      },
    });
  });

  it("reads the English format", () => {
    const text = value({ amount: "1,065.5" });

    const result = parseValueForm(text, "en-GB", current, TODAY);

    expect(result).toMatchObject({ input: { amount: "1065.5" } });
  });

  it("takes zero as an amount but not a blank", () => {
    expect(parseValue({ amount: "0" })).toMatchObject({
      input: { amount: "0" },
    });
    expect(parseValue({ amount: " " })).toEqual(invalid("amount"));
  });

  it.each([
    ["999999999999,99", true],
    ["1000000000000", false],
    ["1,234", false],
  ])("limits the amount: %s", (amount, ok) => {
    expect(parseValue({ amount }).ok).toBe(ok);
  });

  it("requires a basis for income only", () => {
    expect(parseValue({ kind: "base-salary" })).toEqual(invalid("basis"));
    expect(parseValue({ kind: "base-salary", basis: "gross" })).toMatchObject({
      input: { basis: "gross" },
    });
  });

  it.each(["base-salary", "other-spending"])(
    "rejects a treatment other than count for %s",
    (kind) => {
      expect(parseValue({ kind, basis: "net", treatment: "ignore" })).toEqual(
        invalid("treatment"),
      );
    },
  );

  it.each(["subscription", "loan", "bill"])("lets a %s be ignored", (kind) => {
    expect(parseValue({ kind, treatment: "ignore" })).toMatchObject({
      input: { treatment: "ignore" },
    });
  });

  it("drops the loan terms of another kind, even invalid ones", () => {
    const result = parseValue({
      remaining_principal: "x",
      end_date: "2027-01-01",
    });

    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result)).not.toContain("end_date");
  });

  it("reads the loan terms", () => {
    const result = parseValue({
      kind: "loan",
      remaining_principal: "5.000",
      principal_as_of: "2026-12-14",
      interest_rate: "3,25",
      end_date: "2029-01-01",
    });

    expect(result).toMatchObject({
      input: {
        remaining_principal: "5000",
        principal_as_of: "2026-12-14",
        interest_rate: "0.0325",
        end_date: "2029-01-01",
      },
    });
  });

  it.each([
    [{ remaining_principal: "1" }, "principal_as_of"],
    [{ principal_as_of: TODAY }, "remaining_principal"],
    [
      { remaining_principal: "1", principal_as_of: "2026-12-15" },
      "principal_as_of",
    ],
    [{ interest_rate: "101" }, "interest_rate"],
    [{ interest_rate: "x" }, "interest_rate"],
    [{ end_date: "2027-02-30" }, "end_date"],
  ])("rejects loan terms %j", (terms, field) => {
    expect(parseValue({ kind: "loan", ...terms })).toEqual(invalid(field));
  });

  it("rejects an unknown kind and frequency", () => {
    expect(parseValue({ kind: "rent", frequency: "daily" })).toEqual(
      invalid("kind", "frequency"),
    );
  });
});

describe("provinces", () => {
  it("match the backend's 52 provinces and 19 communities", () => {
    const geo = readFileSync(
      new URL(
        "../../../backend/src/assets_and_funds/schemas/geo.py",
        import.meta.url,
      ),
      "utf8",
    );
    const backend = [...geo.matchAll(/"(\d\d)": "([\d ]+)"/g)].flatMap(
      ([, community, codes = ""]) =>
        codes.split(" ").map((code) => `${code}:${community}`),
    );

    const own = PROVINCES.map((p) => `${p.code}:${p.community}`);

    expect(own).toEqual(backend.toSorted());
    expect(PROVINCES).toHaveLength(52);
    expect(new Set(PROVINCES.map((p) => p.community)).size).toBe(19);
  });
});

describe("groupExpenses", () => {
  const concept = (key: string, purpose: ExpenseConcept["purpose"]) =>
    ({ key, purpose }) as ExpenseConcept; // only these two are read

  it("puts every concept in exactly one list", () => {
    const breakdown = {
      recurring: [
        concept("a", "subscription"),
        concept("b", "bill"),
        concept("c", "loan"),
        concept("d", null),
      ],
      candidates: [concept("e", null), concept("f", "loan")],
      cancelled: [concept("g", "loan")],
      ignored: [concept("h", "bill")],
      other_spending: { items: [concept("i", "loan")] },
    } as unknown as ExpenseBreakdown; // the totals are not read

    const groups = groupExpenses(breakdown);

    const keys = Object.fromEntries(
      Object.entries(groups).map(([name, list]) => [
        name,
        list.map((c) => c.key),
      ]),
    );
    expect(keys).toEqual({
      subscriptions: ["a"],
      bills: ["b"],
      loans: ["c", "f"],
      other: ["d", "e"],
      otherItems: ["i"],
      excluded: ["g", "h"],
    });
  });
});

describe("conceptPlace", () => {
  it("says which list of the breakdown counts the concept", () => {
    const [counted, candidate, cancelled, ignored, item] = Array.from(
      { length: 5 },
      () => ({}) as ExpenseConcept, // told apart by identity
    );
    const breakdown = {
      recurring: [counted],
      candidates: [candidate],
      cancelled: [cancelled],
      ignored: [ignored],
    } as unknown as ExpenseBreakdown; // only the lists are read

    const places = [counted, candidate, cancelled, ignored, item].map((c) =>
      conceptPlace(breakdown, c!),
    );

    expect(places).toEqual([
      "counted",
      "candidate",
      "excluded",
      "excluded",
      "other",
    ]);
  });
});

describe("needsReview", () => {
  it.each([
    [["short-history"], "counted", true],
    [[], "counted", false],
    [[], "candidate", true],
    [["unidentified-purpose"], "other", false],
    [["unknown-loan-terms"], "excluded", false],
  ] as const)("needsReview_%j_%s_is%s", (warnings, place, expected) => {
    expect(needsReview(warnings, place)).toBe(expected);
  });
});

describe("rowsToReview", () => {
  it("lists nothing when nothing was read", () => {
    expect(rowsToReview(null, null)).toEqual([]);
  });
});

describe("prefillValueForm", () => {
  const value = {
    kind: "loan",
    amount: "2100.00",
    currency: "EUR",
    frequency: "monthly",
    treatment: "count",
  } as const;
  const suggestion = {
    ...value,
    coverage_start: "2026-09-01",
    coverage_end: "2026-11-30",
    confidence: "high",
  } as const;
  const detected = { kind: "bill", amount: "10.00", frequency: "weekly" };

  it.each([
    [
      "the manual value",
      { override: { ...value, amount: "5.00" }, suggestion },
      "5,00",
    ],
    ["else the suggestion", { override: null, suggestion }, "2100,00"],
    ["else what was detected", undefined, "10,00"],
  ])("prefillValueForm_takes_%s", (_, row, amount) => {
    const text = prefillValueForm(
      row && { key: "k", origin: "manual", ...row },
      detected,
      "es-ES",
      "2026-12-30",
    );

    expect(text.amount).toBe(amount);
  });

  it("prefillValueForm_keeps_the_dot_in_english", () => {
    const text = prefillValueForm(undefined, detected, "en-GB", "2026-12-30");

    expect(text.amount).toBe("10.00");
  });

  it("prefillValueForm_leaves_a_candidate_without_cadence_to_choose", () => {
    const text = prefillValueForm(
      undefined,
      { kind: null, amount: "24.50", frequency: null },
      "es-ES",
      "2026-12-30",
    );

    expect(text).toMatchObject({
      kind: "",
      frequency: "",
      treatment: "count",
      principal_as_of: "2026-12-30",
    });
    expect(
      parseValueForm(
        { ...text, treatment: "ignore" },
        "es-ES",
        { currency: "EUR" },
        "2026-12-30",
      ),
    ).toEqual({ ok: false, fields: ["kind", "frequency"] });
  });

  it("prefillValueForm_shows_the_stored_loan_terms", () => {
    const override = {
      ...value,
      remaining_principal: "8765.40",
      principal_as_of: "2026-11-23",
      interest_rate: "0.0432",
      end_date: "2029-05-17",
    };

    const text = prefillValueForm(
      { key: "k", origin: "manual", override, suggestion: null },
      detected,
      "es-ES",
      "2026-12-30",
    );

    expect(text).toMatchObject({
      remaining_principal: "8765,40",
      principal_as_of: "2026-11-23",
      interest_rate: "4,32",
      end_date: "2029-05-17",
    });
  });
});

describe("treatmentText", () => {
  const values = prefillValueForm(
    undefined,
    { kind: null, amount: "24.50", frequency: "monthly" },
    "es-ES",
    "2027-01-02",
  );

  it.each(["residual", "ignore"] as const)(
    "treatmentText_unknownType_%s_goesAsABill",
    (treatment) => {
      expect(treatmentText(values, treatment)).toMatchObject({
        kind: "bill",
        treatment,
        principal_as_of: "",
      });
    },
  );

  it.each([
    ["type", values, "count"],
    ["amount", { ...values, amount: "" }, "ignore"],
    ["frequency", { ...values, frequency: "" }, "residual"],
  ] as const)("treatmentText_missing_%s_isNull", (_, given, treatment) => {
    expect(treatmentText(given, treatment)).toBeNull();
  });
});
