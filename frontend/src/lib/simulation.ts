import { z } from "zod";
import type { Goal, SimulationRequest } from "@/lib/api/generated";
import { zSimulationRequest } from "@/lib/api/generated/zod.gen";
import { compareDecimal, ratio, sumDecimals } from "@/lib/decimal";
import {
  check,
  parseDecimalInput,
  type Parsed,
  percentToFraction,
} from "@/lib/estimates";
import type { Locale } from "@/lib/format";

/** The horizons the API accepts, in years. */
export const HORIZONS = [
  1, 2, 3, 5, 10, 15, 20, 25, 30, 40,
] as const satisfies readonly SimulationRequest["horizon"][];

/** The goal types the API accepts, in the order the form offers them. */
export const GOAL_KINDS = [
  "home",
  "car",
  "savings",
  "other",
] as const satisfies readonly Goal["kind"][];

/** The choice of having no goal, told apart from not having chosen yet (an empty `kind`). */
export const NO_GOAL = "none";

/** Whether a `kind` of the form asks for a goal. */
export const hasGoal = (kind: string): boolean =>
  kind !== "" && kind !== NO_GOAL;

/** Starting assumptions of the form, as the fractions the API takes. */
export const DEFAULT_RATES = {
  inflation: "0.02",
  salary_growth: "0.02",
} as const;

// the backend's bounds; the generated schema lacks them
const RATE_BOUNDS = {
  inflation: ["-0.05", "0.25"],
  salary_growth: ["-0.20", "0.25"],
} as const;
const RATE_DECIMALS = 4; // of the fraction: 2 of the percentage

/** Raw text of the projection form; rates are percentages. See {@link hasGoal} for `kind`. */
export const zSimulationText = z.object({
  horizon: z.string(),
  inflation: z.string(),
  salary_growth: z.string(),
  kind: z.string().default(""),
  amount: z.string().default(""),
  target_date: z.string().default(""),
  price_basis: z.string().default(""),
  home_payment: z.string().default(""),
  name: z.string().default(""),
});
export type SimulationFormText = z.input<typeof zSimulationText>;

export type SimulationField = keyof SimulationFormText;

const isoDay = (time: number): string =>
  new Date(time).toISOString().slice(0, 10);

/**
 * The dates a goal can be due: from next month to the last month of the horizon, in UTC.
 *
 * @param today - ISO date.
 * @param horizon - Years.
 */
export function goalDateRange(
  today: string,
  horizon: number,
): { min: string; max: string } {
  const date = new Date(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return {
    min: isoDay(Date.UTC(year, month + 1, 1)),
    // day 0 is the last day of the month before
    max: isoDay(Date.UTC(year, month + horizon * 12 + 1, 0)),
  };
}

// a percentage that may be negative, typed with a hyphen or a minus sign
function readRate(
  text: string,
  locale: Locale,
  [min, max]: readonly [string, string],
): string | null {
  const [, sign, digits = ""] = /^([-−]?)(.*)$/.exec(text.trim()) ?? [];
  const size = percentToFraction(digits, locale);
  if (size === null) return null;
  const rate = sign && size !== "0" ? `-${size}` : size;
  const decimals = size.split(".")[1]?.length ?? 0;
  const inRange =
    compareDecimal(rate, min) >= 0 && compareDecimal(rate, max) <= 0;
  return decimals <= RATE_DECIMALS && inRange ? rate : null;
}

// the goal of the form and the fields rejected by hand
function readGoal(
  text: z.output<typeof zSimulationText>,
  locale: Locale,
  today: string,
) {
  const invalid: SimulationField[] = [];
  const amount = parseDecimalInput(text.amount, locale);
  if (amount === null || compareDecimal(amount, "0") <= 0)
    invalid.push("amount");

  const horizon = HORIZONS.find((years) => years === Number(text.horizon));
  // without a horizon there is no range: that field is reported instead
  if (horizon) {
    const { min, max } = goalDateRange(today, horizon);
    if (text.target_date < min || text.target_date > max)
      invalid.push("target_date");
  }

  return {
    goal: {
      kind: text.kind,
      amount,
      target_date: text.target_date,
      price_basis: text.price_basis,
      home_payment: text.kind === "home" ? text.home_payment : undefined,
      name: text.kind === "other" ? text.name.trim() : undefined,
    },
    invalid,
  };
}

/**
 * Reads the projection form. Without a goal its fields are ignored; only a home sends its payment
 * and only `other` its name.
 *
 * @param today - ISO date, which bounds the goal date.
 */
export function parseSimulationForm(
  raw: SimulationFormText,
  locale: Locale,
  today: string,
): Parsed<SimulationRequest, SimulationField> {
  const text = zSimulationText.parse(raw);
  const inflation = readRate(text.inflation, locale, RATE_BOUNDS.inflation);
  const salaryGrowth = readRate(
    text.salary_growth,
    locale,
    RATE_BOUNDS.salary_growth,
  );
  const goal = hasGoal(text.kind) ? readGoal(text, locale, today) : null;
  const invalid: SimulationField[] = [...(goal?.invalid ?? [])];
  if (inflation === null) invalid.push("inflation");
  if (salaryGrowth === null) invalid.push("salary_growth");

  return check(
    zSimulationRequest,
    {
      horizon: Number(text.horizon),
      assumptions: { inflation, salary_growth: salaryGrowth },
      goal: goal?.goal,
    },
    invalid,
  );
}

/**
 * What is left each month: a twelfth of the yearly take-home pay less the yearly spending.
 *
 * @param netYear - Yearly take-home pay, as a decimal string.
 * @param spendingYear - Yearly spending, as a decimal string.
 * @returns A decimal string, negative when spending is higher, or `null` if either is unknown.
 */
export function monthlySavings(
  netYear: string | null,
  spendingYear: string | null,
): string | null {
  if (netYear === null || spendingYear === null) return null;
  return ratio(sumDecimals([netYear, `-${spendingYear}`]), "12");
}
