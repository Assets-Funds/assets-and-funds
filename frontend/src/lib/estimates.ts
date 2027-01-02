import { z } from "zod";
import type {
  ExpenseBreakdown,
  ExpenseConcept,
  IncomeEstimate,
  PersonalData,
  ProfileValue,
  ProfileValueInput,
} from "@/lib/api/generated";
import { zPersonalData, zProfileValueInput } from "@/lib/api/generated/zod.gen";
import { compareDecimal } from "@/lib/decimal";
import type { Locale } from "@/lib/format";
import { PROVINCES } from "@/lib/provinces";

const MAX_DEDUCTION_RATE = "0.6"; // the backend's bound; the generated schema lacks it
/** The kinds of income, as the profile lists them. */
export const INCOME_KINDS = [
  "base-salary",
  "variable-pay",
  "other-income",
] as const;
const REPEATABLE_KINDS = new Set(["subscription", "loan", "bill"]);

/** Raw text of the personal data form; `deduction_rate` is a percentage. */
export const zPersonalText = z.object({
  age: z.string(),
  province: z.string(),
  city: z.string(),
  deduction_rate: z.string(),
});
export type PersonalFormText = z.infer<typeof zPersonalText>;

/** Raw text of an income or expense form; `interest_rate` is a percentage. */
export const zValueText = z.object({
  kind: z.string(),
  amount: z.string(),
  frequency: z.string(),
  basis: z.string().default(""),
  treatment: z.string().default(""),
  remaining_principal: z.string().default(""),
  principal_as_of: z.string().default(""),
  interest_rate: z.string().default(""),
  end_date: z.string().default(""),
});
export type ValueFormText = z.input<typeof zValueText>;

export type PersonalField = keyof PersonalData;
export type ValueField = keyof ProfileValueInput;

/** The API input, or the names of the fields to correct. */
export type Parsed<Input, Field> =
  { ok: true; input: Input } | { ok: false; fields: Field[] };

/**
 * Reads a non-negative number as typed in a locale. Thousands separators are accepted only in
 * their place: `1.23` is not a Spanish number.
 *
 * @returns A decimal string with a dot, or `null` when blank or not a number.
 */
export function parseDecimalInput(text: string, locale: Locale): string | null {
  const [group, point] = locale === "es-ES" ? ["\\.", ","] : [",", "\\."];
  const match = new RegExp(
    `^([1-9]\\d{0,2}(?:${group}\\d{3})+|\\d+)(?:${point}(\\d+))?$`,
  ).exec(text.trim());
  if (!match?.[1]) return null;
  const whole = match[1].replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return match[2] ? `${whole}.${match[2]}` : whole;
}

// moves the decimal point of a canonical decimal string, without floats
function shiftPoint(value: string, places: number): string {
  const [whole = "", fraction = ""] = value.split(".");
  const digits = "0".repeat(Math.max(-places, 0)) + whole + fraction;
  const at = digits.length - fraction.length + places;
  const padded = digits.padEnd(at, "0");
  const head = padded.slice(0, at).replace(/^0+(?=\d)/, "") || "0";
  const tail = padded.slice(at).replace(/0+$/, "");
  return tail ? `${head}.${tail}` : head;
}

/**
 * Turns a typed percentage into the fraction the API takes: `21,5` is `0.215`.
 *
 * @returns `null` when blank or not a number.
 */
export function percentToFraction(text: string, locale: Locale): string | null {
  const percent = parseDecimalInput(text, locale);
  return percent === null ? null : shiftPoint(percent, -2);
}

/** The text of a number field for an API decimal: `2100.00` is `2100,00` in Spanish. */
export function decimalToInput(value: string, locale: Locale): string {
  return locale === "es-ES" ? value.replace(".", ",") : value;
}

/** The text of a percentage field for an API fraction: `0.215` is `21,5` in Spanish. */
export function fractionToPercent(fraction: string, locale: Locale): string {
  return decimalToInput(shiftPoint(fraction, 2), locale);
}

/**
 * Joins the hand-made checks with those of the generated schema.
 *
 * @param invalid - Fields already rejected by hand.
 * @returns The schema's input, or every rejected field, named by the end of its path.
 */
export function check<Input, Field extends string>(
  schema: z.ZodType<Input>,
  candidate: unknown,
  invalid: readonly Field[],
): Parsed<Input, Field> {
  const result = schema.safeParse(candidate);
  if (result.success && !invalid.length)
    return { ok: true, input: result.data };
  const issues = result.success ? [] : result.error.issues;
  // the schema's paths are its own field names
  const fields = issues.map((i) => String(i.path.at(-1)) as Field);
  return { ok: false, fields: [...new Set([...invalid, ...fields])] };
}

/**
 * Reads the personal data form. The result replaces the stored data: a blank field clears it.
 *
 * @param current - Stored data: an unchanged age keeps its date.
 * @param today - ISO date given to a new age.
 */
export function parsePersonalForm(
  text: PersonalFormText,
  locale: Locale,
  current: PersonalData,
  today: string,
): Parsed<PersonalData, PersonalField> {
  const invalid: PersonalField[] = [];

  const ageText = text.age.trim();
  const age = /^\d+$/.test(ageText) ? Number(ageText) : null;
  if (ageText && age === null) invalid.push("age");

  const province = PROVINCES.find((p) => p.code === text.province);
  const city = text.city.trim() || null;
  if ((text.province && !province) || (city && !province))
    invalid.push("province");

  const rate = percentToFraction(text.deduction_rate, locale);
  if (
    (text.deduction_rate.trim() && rate === null) ||
    (rate !== null && compareDecimal(rate, MAX_DEDUCTION_RATE) > 0)
  )
    invalid.push("deduction_rate");

  const unchanged = age === current.age && current.age_as_of;
  return check(
    zPersonalData,
    {
      age,
      age_as_of: age === null ? null : unchanged || today,
      community: province?.community ?? null,
      province: province?.code ?? null,
      city,
      deduction_rate: rate,
    },
    invalid,
  );
}

const nextDay = (day: string): string =>
  new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

/** The loan terms of the form; blank ones are unknown. */
function readLoanTerms(
  text: z.output<typeof zValueText>,
  locale: Locale,
  today: string,
) {
  const invalid: ValueField[] = [];
  const principal = parseDecimalInput(text.remaining_principal, locale);
  const rate = percentToFraction(text.interest_rate, locale);
  const asOf = text.principal_as_of || null;
  if (text.remaining_principal.trim() && principal === null)
    invalid.push("remaining_principal");
  if (text.interest_rate.trim() && rate === null) invalid.push("interest_rate");
  // the balance and its date go together
  if (principal !== null && !asOf) invalid.push("principal_as_of");
  if (asOf && !text.remaining_principal.trim())
    invalid.push("remaining_principal");
  // tomorrow is allowed: the user's date may be ahead of UTC
  if (asOf && asOf > nextDay(today)) invalid.push("principal_as_of");
  return {
    terms: {
      remaining_principal: principal,
      principal_as_of: asOf,
      interest_rate: rate,
      end_date: text.end_date || null,
    },
    invalid,
  };
}

/**
 * Reads an income or expense form. An amount of zero is zero; a blank one is missing. Only income
 * sends a basis and only a loan its terms.
 *
 * @param current - Stored label and currency, which the form does not change.
 * @param today - ISO date, to reject a balance dated in the future.
 */
export function parseValueForm(
  raw: ValueFormText,
  locale: Locale,
  current: Pick<ProfileValueInput, "label" | "currency">,
  today: string,
): Parsed<ProfileValueInput, ValueField> {
  const text = zValueText.parse(raw);
  const invalid: ValueField[] = [];
  const isIncome = (INCOME_KINDS as readonly string[]).includes(text.kind);
  if (isIncome && !text.basis) invalid.push("basis");
  const treatment = text.treatment || "count";
  // a type not chosen yet is reported on its own field
  if (text.kind && treatment !== "count" && !REPEATABLE_KINDS.has(text.kind))
    invalid.push("treatment");

  const loan = text.kind === "loan" ? readLoanTerms(text, locale, today) : null;

  return check(
    zProfileValueInput,
    {
      kind: text.kind,
      label: current.label ?? null,
      amount: parseDecimalInput(text.amount, locale),
      currency: current.currency,
      frequency: text.frequency,
      basis: isIncome ? text.basis || null : undefined,
      treatment,
      ...loan?.terms,
    },
    [...invalid, ...(loan?.invalid ?? [])],
  );
}

/** What the statements show for a concept without a stored value. */
export type DetectedValue = {
  kind: string | null;
  amount?: string | null;
  frequency?: string | null;
  basis?: string | null;
  loanTerms?: ExpenseConcept["loan_terms"];
};

/**
 * The starting text of an income or expense form: the manual value, else the suggestion, else what
 * was detected. A balance without date is dated today.
 *
 * @param today - ISO date.
 */
export function prefillValueForm(
  row: ProfileValue | undefined,
  detected: DetectedValue,
  locale: Locale,
  today: string,
): Required<ValueFormText> {
  const value = row?.override ?? row?.suggestion;
  const amount = value?.amount ?? detected.amount;
  const terms = value ?? detected.loanTerms;
  const principal = value
    ? value.remaining_principal
    : detected.loanTerms?.remaining_principal?.amount;
  return {
    kind: value?.kind ?? detected.kind ?? "",
    amount: amount ? decimalToInput(amount, locale) : "",
    frequency: value?.frequency ?? detected.frequency ?? "",
    basis: value?.basis ?? detected.basis ?? "",
    treatment: value?.treatment ?? "count",
    remaining_principal: principal ? decimalToInput(principal, locale) : "",
    principal_as_of: terms?.principal_as_of ?? today,
    interest_rate: terms?.interest_rate
      ? fractionToPercent(terms.interest_rate, locale)
      : "",
    end_date: terms?.end_date ?? "",
  };
}

/** How an expense counts: on its own, inside the other spending or not at all. */
export type Treatment = "count" | "residual" | "ignore";

/**
 * What saving only the treatment of a candidate sends. One of unknown type goes as a bill unless
 * it is to count on its own: then its type has to be chosen.
 *
 * @param values - The starting text of its form.
 * @returns `null` when the type, amount or frequency is missing.
 */
export function treatmentText(
  values: Required<ValueFormText>,
  treatment: Treatment,
): ValueFormText | null {
  const kind = values.kind || (treatment === "count" ? "" : "bill");
  if (!kind || !values.amount || !values.frequency) return null;
  return {
    ...values,
    kind,
    treatment,
    // the date the form proposes goes with no balance
    principal_as_of: values.remaining_principal ? values.principal_as_of : "",
  };
}

/** The expense concepts as the profile shows them: each one is in exactly one list. */
export type ExpenseGroups = Record<
  "subscriptions" | "bills" | "loans" | "other" | "otherItems" | "excluded",
  ExpenseConcept[]
>;

/**
 * Sorts the breakdown as the profile lists it: recurring and candidate concepts by type, those of
 * unknown type in `other`; cancelled and ignored ones are excluded.
 */
export function groupExpenses(breakdown: ExpenseBreakdown): ExpenseGroups {
  const { recurring, candidates, cancelled, ignored } = breakdown;
  const open = [...recurring, ...candidates];
  const of = (purpose: ExpenseConcept["purpose"]): ExpenseConcept[] =>
    open.filter((c) => c.purpose === purpose);
  return {
    subscriptions: of("subscription"),
    bills: of("bill"),
    loans: of("loan"),
    other: of(null),
    otherItems: [...(breakdown.other_spending?.items ?? [])],
    excluded: [...cancelled, ...ignored],
  };
}

/**
 * How a concept counts: on its own (`counted`), as a candidate or an item already inside the other
 * spending (`candidate`, `other`), or not at all (`excluded`).
 */
export type ConceptPlace = "counted" | "candidate" | "other" | "excluded";

/** Where a concept of the breakdown counts. */
export function conceptPlace(
  breakdown: ExpenseBreakdown,
  concept: ExpenseConcept,
): ConceptPlace {
  if (breakdown.recurring.includes(concept)) return "counted";
  if (breakdown.candidates.includes(concept)) return "candidate";
  return [...breakdown.cancelled, ...breakdown.ignored].includes(concept)
    ? "excluded"
    : "other";
}

/**
 * The only rule for "to review": a candidate, or a counted estimate with warnings. What is excluded
 * or already inside the other spending never is.
 */
export function needsReview(
  warnings: readonly string[],
  place: ConceptPlace = "counted",
): boolean {
  return place === "candidate" || (place === "counted" && warnings.length > 0);
}

/** A row that waits for review: an income is named by its kind, a concept by its label. */
export type ReviewRow = { key: string } & (
  { income: (typeof INCOME_KINDS)[number] } | { label: string | null }
);

/**
 * The rows that `needsReview` marks, in the order the profile lists them.
 *
 * @param income - `null` when it could not be read; the same for `expenses`.
 */
export function rowsToReview(
  income: IncomeEstimate | null,
  expenses: ExpenseBreakdown | null,
): ReviewRow[] {
  const incomes = INCOME_KINDS.filter((kind) =>
    needsReview(
      income?.sources.filter((s) => s.kind === kind).flatMap((s) => s.review) ??
        [],
    ),
  ).map((kind) => ({ key: kind, income: kind }));
  if (!expenses) return incomes;
  const { subscriptions, bills, loans, other } = groupExpenses(expenses);
  const concepts = [...subscriptions, ...bills, ...loans, ...other]
    .filter((c) => needsReview(c.flags, conceptPlace(expenses, c)))
    .map((c) => ({ key: c.key, label: c.label }));
  return [...incomes, ...concepts];
}
