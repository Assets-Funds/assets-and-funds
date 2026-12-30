import { describe, expect, it } from "vitest";
import type { ProfileValueInput } from "@/lib/api/generated";
import {
  zExpenseBreakdown,
  zFinancialProfile,
} from "@/lib/api/generated/zod.gen";
import { sumDecimals } from "@/lib/decimal";
import { createMockProfile, profileFixtures } from "./profile";

const POWER = "00000000-0000-4000-8000-000000000002";
const IGNORED = "00000000-0000-4000-8000-000000000004";
const CANDIDATE = "00000000-0000-4000-8000-000000000005";

const bill: ProfileValueInput = {
  kind: "bill",
  amount: "70",
  currency: "EUR",
  frequency: "monthly",
};

const keys = (concepts: readonly { key: string }[]): string[] =>
  concepts.map((c) => c.key);

describe("mock profile", () => {
  it("fixtures add up: annual total and eligible spending", () => {
    const { recurring, ignored, other_spending, reconciliation, annual_total } =
      profileFixtures.expenses;
    const annual = [
      ...recurring.map((c) => c.annual ?? "0"),
      other_spending?.annual ?? "0",
    ];
    expect(sumDecimals(annual)).toBe(sumDecimals([annual_total ?? "0"]));
    expect(
      sumDecimals([
        ...[...recurring, ...ignored].map((c) => c.observed),
        other_spending?.observed ?? "0",
      ]),
    ).toBe(sumDecimals([reconciliation?.eligible_spending ?? "0"]));
  });

  it("putProfilePersonal_partialData_isReadAgainWithTheRestCleared", async () => {
    const client = createMockProfile();

    await client.putProfilePersonal({ age: 34, age_as_of: "2026-12-13" });

    const { personal } = await client.getProfile();
    expect(personal).toMatchObject({ age: 34, community: null });
  });

  it("putProfileValue_newAmount_updatesValueAndConceptButNotTotals", async () => {
    const client = createMockProfile();

    const profile = await client.putProfileValue(POWER, bill);

    expect(await client.getProfile()).toEqual(profile);
    expect(profile.values.find((v) => v.key === POWER)?.override?.amount).toBe(
      "70",
    );
    const expenses = await client.getProfileExpenses();
    expect(expenses.recurring.find((c) => c.key === POWER)).toMatchObject({
      amount: "70.00",
      annual: "840.00",
      origin: "manual",
    });
    expect(expenses.annual_total).toBe(profileFixtures.expenses.annual_total);
  });

  it.each([
    ["ignore", "ignored"],
    ["residual", "residual"],
  ] as const)(
    "putProfileValue_%s_movesTheExpenseAndDropsItsSuggestion",
    async (treatment, group) => {
      const client = createMockProfile();

      const profile = await client.putProfileValue(POWER, {
        ...bill,
        treatment,
      });

      expect(
        profile.values.find((v) => v.key === POWER)?.suggestion,
      ).toBeNull();
      const expenses = await client.getProfileExpenses();
      const target =
        group === "ignored" ? expenses.ignored : expenses.other_spending?.items;
      expect(keys(target ?? [])).toContain(POWER);
      expect(keys(expenses.recurring)).not.toContain(POWER);
    },
  );

  it("deleteProfileValue_afterIgnoring_restoresSuggestionAndGroup", async () => {
    const client = createMockProfile();
    await client.putProfileValue(POWER, { ...bill, treatment: "ignore" });

    const profile = await client.deleteProfileValue(POWER);

    expect(profile.values.find((v) => v.key === POWER)).toMatchObject({
      origin: "inferred",
      override: null,
      suggestion: { amount: "58.40" },
    });
    const expenses = await client.getProfileExpenses();
    expect(expenses.recurring.find((c) => c.key === POWER)).toMatchObject({
      amount: "58.40",
      origin: "inferred",
    });
    expect(keys(expenses.ignored)).toEqual([IGNORED]);
  });

  it("deleteProfileValue_ignoredFixture_suggestsItFromItsPayments", async () => {
    const client = createMockProfile();

    const profile = await client.deleteProfileValue(IGNORED);

    expect(profile.values.find((v) => v.key === IGNORED)?.suggestion).toEqual(
      expect.objectContaining({ amount: "20.00", kind: "bill" }),
    );
    const expenses = await client.getProfileExpenses();
    expect(keys(expenses.recurring)).toContain(IGNORED);
    expect(expenses.ignored).toEqual([]);
    expect(zFinancialProfile.parse(profile)).toEqual(profile);
    expect(zExpenseBreakdown.parse(expenses)).toEqual(expenses);
  });

  it("deleteProfileValue_countedCandidate_returnsItToCandidates", async () => {
    const client = createMockProfile();
    await client.putProfileValue(CANDIDATE, { ...bill, kind: "loan" });
    const counted = await client.getProfileExpenses();
    expect(counted.recurring.find((c) => c.key === CANDIDATE)).toMatchObject({
      purpose: "loan",
      flags: ["unidentified-purpose", "unknown-loan-terms"],
    });

    const profile = await client.deleteProfileValue(CANDIDATE);

    expect(profile).toEqual(profileFixtures.profile);
    expect(await client.getProfileExpenses()).toEqual(profileFixtures.expenses);
  });

  it("deleteProfileValue_otherSpending_restoresTheInferredFigure", async () => {
    const client = createMockProfile();
    await client.putProfileValue("other-spending", {
      ...bill,
      kind: "other-spending",
    });

    await client.deleteProfileValue("other-spending");

    expect(await client.getProfileExpenses()).toEqual(profileFixtures.expenses);
  });
});
