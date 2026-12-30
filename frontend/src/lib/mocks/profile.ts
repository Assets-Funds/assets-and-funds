import type { ApiClient } from "@/lib/api/client";
import type {
  ExpenseBreakdown,
  ExpenseConcept,
  FinancialProfile,
  ProfileValue,
  ProfileValueInput,
  SuggestedValue,
} from "@/lib/api/generated";
import {
  zExpenseBreakdown,
  zFinancialProfile,
  zIncomeEstimate,
  zProfileValueInput,
  zSuggestedValue,
} from "@/lib/api/generated/zod.gen";
import { compareDecimal, sumDecimals } from "@/lib/decimal";
import expenses from "./fixtures/expenses.json";
import income from "./fixtures/income.json";
import profile from "./fixtures/profile.json";

/** Profile fixtures validated against the generated schemas. */
export const profileFixtures = {
  profile: zFinancialProfile.parse(profile),
  income: zIncomeEstimate.parse(income),
  expenses: zExpenseBreakdown.parse(expenses),
} as const;

/** What the mock profile writes change. */
type MockProfileState = {
  profile: FinancialProfile;
  expenses: ExpenseBreakdown;
};

type Group = "recurring" | "candidates" | "cancelled" | "ignored" | "residual";
type Placed = { group: Group; concept: ExpenseConcept };
type Purpose = NonNullable<ExpenseConcept["purpose"]>;

const PERIODS_PER_YEAR: Record<ProfileValueInput["frequency"], number> = {
  weekly: 52,
  monthly: 12,
  bimonthly: 6,
  quarterly: 4,
  semiannual: 2,
  annual: 1,
};

const freshState = (): MockProfileState => ({
  profile: profileFixtures.profile,
  expenses: profileFixtures.expenses,
});

const isPurpose = (kind: ProfileValueInput["kind"]): kind is Purpose =>
  kind === "subscription" || kind === "loan" || kind === "bill";

// two decimals, as the backend sends money
const toMoney = (...amounts: string[]): string =>
  sumDecimals(amounts).slice(0, -10);

const toYearly = (
  value: Pick<ProfileValueInput, "amount" | "currency" | "frequency">,
): string | null =>
  value.currency === "EUR" // shortcut: no rates in the mock, so no EUR figure
    ? toMoney(
        ...Array<string>(PERIODS_PER_YEAR[value.frequency]).fill(value.amount),
      )
    : null;

function locate(breakdown: ExpenseBreakdown, key: string): Placed | null {
  const groups: [Group, readonly ExpenseConcept[]][] = [
    ["recurring", breakdown.recurring],
    ["candidates", breakdown.candidates],
    ["cancelled", breakdown.cancelled],
    ["ignored", breakdown.ignored],
    ["residual", breakdown.other_spending?.items ?? []],
  ];
  for (const [group, concepts] of groups) {
    const concept = concepts.find((c) => c.key === key);
    if (concept) return { group, concept };
  }
  return null;
}

/** Takes a concept out of every group and puts it in its new one, if any. */
function move(
  breakdown: ExpenseBreakdown,
  key: string,
  placed: Placed | null,
): ExpenseBreakdown {
  const into = (group: Group, concepts: readonly ExpenseConcept[]) => {
    const others = concepts.filter((c) => c.key !== key);
    if (placed?.group !== group) return others;
    return [...others, placed.concept].sort(
      (a, b) =>
        compareDecimal(b.observed, a.observed) || a.key.localeCompare(b.key),
    );
  };
  const other = breakdown.other_spending;
  return {
    ...breakdown,
    recurring: into("recurring", breakdown.recurring),
    candidates: into("candidates", breakdown.candidates),
    cancelled: into("cancelled", breakdown.cancelled),
    ignored: into("ignored", breakdown.ignored),
    other_spending: other && {
      ...other,
      items: into("residual", other.items),
    },
  };
}

/** The suggestion of the fixtures or, for a detected expense without one, its payments'. */
function suggest(key: string): SuggestedValue | null {
  const stored = profileFixtures.profile.values.find((v) => v.key === key);
  if (stored?.suggestion) return stored.suggestion;
  const concept = locate(profileFixtures.expenses, key)?.concept;
  const days = concept?.movements.map((m) => m.booking_date).sort() ?? [];
  if (!concept?.purpose || concept.confidence === "low" || !days.length)
    return null;
  return zSuggestedValue.parse({
    kind: concept.purpose,
    label: concept.label,
    amount: concept.amount,
    currency: "EUR",
    frequency: concept.cadence,
    coverage_start: days[0],
    coverage_end: days.at(-1),
    confidence: concept.confidence,
  });
}

function toLoanTerms(
  value: ProfileValueInput,
): NonNullable<ExpenseConcept["loan_terms"]> {
  const principal = value.remaining_principal;
  return {
    remaining_principal: principal
      ? { amount: toMoney(principal), currency: value.currency }
      : null,
    principal_as_of: value.principal_as_of ?? null,
    interest_rate: value.interest_rate ?? null,
    end_date: value.end_date ?? null,
  };
}

function describeConcept(
  concept: ExpenseConcept,
  value: ProfileValueInput,
  origin: ExpenseConcept["origin"],
  group: Group,
): ExpenseConcept {
  const terms = value.kind === "loan" ? toLoanTerms(value) : null;
  const unknownTerms =
    terms &&
    !(terms.remaining_principal && terms.interest_rate && terms.end_date);
  return {
    ...concept,
    origin,
    label: value.label ?? concept.label,
    purpose: isPurpose(value.kind) ? value.kind : concept.purpose,
    cadence: value.frequency,
    amount: value.currency === "EUR" ? toMoney(value.amount) : null,
    annual: group === "ignored" ? null : toYearly(value),
    flags: [
      ...concept.flags.filter((f) => f !== "unknown-loan-terms"),
      ...(unknownTerms ? (["unknown-loan-terms"] as const) : []),
    ],
    loan_terms: terms,
  };
}

/** Where a concept goes without its manual value; `null` when nothing was detected. */
function infer(key: string): Placed | null {
  const found = locate(profileFixtures.expenses, key);
  if (!found || found.concept.origin === "inferred") return found;
  if (!found.concept.movements.length) return null;
  const suggestion = suggest(key);
  return suggestion
    ? {
        group: "recurring",
        concept: describeConcept(
          found.concept,
          suggestion,
          "inferred",
          "recurring",
        ),
      }
    : {
        group: "candidates",
        concept: { ...found.concept, origin: "inferred" },
      };
}

function replaceValue(
  current: FinancialProfile,
  key: string,
  value: ProfileValue | null,
): FinancialProfile {
  const exists = current.values.some((v) => v.key === key);
  const values = exists
    ? current.values.flatMap((v) =>
        v.key !== key ? [v] : value ? [value] : [],
      )
    : [...current.values, ...(value ? [value] : [])];
  return { ...current, values };
}

/**
 * The profile calls of the mock. Writes update the values and move the expense between groups, like
 * the backend; they stay in `state`.
 *
 * shortcut: totals, the income estimate and take-home pay are not recalculated; only the backend
 * can estimate them.
 *
 * @param state - Where the writes are kept; a new one starts from the fixtures.
 */
export function createMockProfile(
  state: MockProfileState = freshState(),
): Pick<
  ApiClient,
  | "getProfile"
  | "getProfileIncome"
  | "getProfileExpenses"
  | "putProfilePersonal"
  | "putProfileValue"
  | "deleteProfileValue"
> {
  return {
    getProfile: async () => state.profile,
    getProfileIncome: async () => profileFixtures.income,
    getProfileExpenses: async () => state.expenses,

    putProfilePersonal: async (input) => {
      // like the backend: a missing field clears it
      const personal = {
        age: null,
        age_as_of: null,
        community: null,
        province: null,
        city: null,
        deduction_rate: null,
        ...input,
      };
      state.profile = { ...state.profile, personal };
      return state.profile;
    },

    putProfileValue: async (key, input) => {
      const override = zProfileValueInput.parse(input);
      const group: Group =
        override.treatment === "count"
          ? "recurring"
          : override.treatment === "ignore"
            ? "ignored"
            : "residual";
      state.profile = replaceValue(state.profile, key, {
        key,
        origin: "manual",
        // only an expense that counts keeps its suggestion
        suggestion: group === "recurring" ? suggest(key) : null,
        override,
      });
      const current = locate(state.expenses, key)?.concept;
      const other = state.expenses.other_spending;
      if (override.kind === "other-spending" && other)
        state.expenses = {
          ...state.expenses,
          other_spending: {
            ...other,
            annual: toYearly(override),
            origin: "manual",
            confidence: null,
          },
        };
      else if (current)
        state.expenses = move(state.expenses, key, {
          group,
          concept: describeConcept(current, override, "manual", group),
        });
      return state.profile;
    },

    deleteProfileValue: async (key) => {
      const suggestion = suggest(key);
      state.profile = replaceValue(
        state.profile,
        key,
        suggestion && {
          key,
          origin: "inferred",
          suggestion,
          override: null,
        },
      );
      const other = state.expenses.other_spending;
      const inferred = profileFixtures.expenses.other_spending;
      state.expenses =
        key === "other-spending" && other && inferred
          ? {
              ...state.expenses,
              other_spending: { ...inferred, items: other.items },
            }
          : move(state.expenses, key, infer(key));
      return state.profile;
    },
  };
}

// on globalThis: pages and server actions may load separate copies of this module
const shared = globalThis as typeof globalThis & {
  aafMockProfile?: MockProfileState;
};

/** The profile calls the app uses in mock mode; its writes last as long as the server. */
export const mockProfile = createMockProfile(
  (shared.aafMockProfile ??= freshState()),
);
