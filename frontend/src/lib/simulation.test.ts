import { describe, expect, it } from "vitest";
import {
  GOAL_KINDS,
  goalDateRange,
  HORIZONS,
  monthlySavings,
  parseSimulationForm,
  type SimulationFormText,
} from "./simulation";

const TODAY = "2026-12-13";
const form = (text: Partial<SimulationFormText>) => ({
  horizon: "10",
  inflation: "2",
  salary_growth: "2",
  ...text,
});
const goal = (text: Partial<SimulationFormText>) =>
  form({
    kind: "car",
    amount: "15000",
    target_date: "2030-06-01",
    price_basis: "today",
    ...text,
  });
const parse = (text: Partial<SimulationFormText>) =>
  parseSimulationForm(form(text), "es-ES", TODAY);
const parseGoal = (text: Partial<SimulationFormText>) =>
  parseSimulationForm(goal(text), "es-ES", TODAY);
const invalid = (...fields: string[]) => ({ ok: false, fields });
const sent = (
  result: ReturnType<typeof parseSimulationForm>,
): Record<string, unknown> => JSON.parse(JSON.stringify(result));

describe("parseSimulationForm", () => {
  it.each(HORIZONS)("parseSimulationForm_horizon_%s_accepted", (horizon) => {
    expect(parse({ horizon: String(horizon) })).toMatchObject({
      ok: true,
      input: { horizon },
    });
  });

  it.each(["", "4", "50"])(
    "parseSimulationForm_horizon_%j_rejected",
    (horizon) => {
      expect(parse({ horizon })).toEqual(invalid("horizon"));
    },
  );

  it.each([
    ["es-ES", "2,55", "0.0255"],
    ["en-GB", "2.55", "0.0255"],
    ["es-ES", "-1,5", "-0.015"],
    ["es-ES", "−1,5", "-0.015"],
    ["es-ES", "-0", "0"],
  ] as const)(
    "parseSimulationForm_%s_rate_%j_readsFraction",
    (locale, inflation, expected) => {
      const result = parseSimulationForm(form({ inflation }), locale, TODAY);

      expect(result).toMatchObject({
        input: { assumptions: { inflation: expected } },
      });
    },
  );

  it.each([
    ["inflation", "-5"],
    ["inflation", "25"],
    ["salary_growth", "-20"],
    ["salary_growth", "25"],
  ] as const)("parseSimulationForm_%s_bound_%s_accepted", (field, text) => {
    expect(parse({ [field]: text }).ok).toBe(true);
  });

  it.each([
    ["inflation", ""],
    ["inflation", "-5,01"],
    ["inflation", "25,01"],
    ["inflation", "2,555"],
    ["inflation", "--2"],
    ["salary_growth", " "],
    ["salary_growth", "-20,01"],
    ["salary_growth", "25,01"],
  ] as const)("parseSimulationForm_%s_%j_rejected", (field, text) => {
    expect(parse({ [field]: text })).toEqual(invalid(field));
  });

  it("parseSimulationForm_noGoal_ignoresGoalFields", () => {
    const result = parse({ amount: "x", target_date: "x", name: "x" });

    expect(sent(result)).toEqual({
      ok: true,
      input: {
        horizon: 10,
        assumptions: {
          inflation: "0.02",
          salary_growth: "0.02",
          fixed_keys: [],
        },
      },
    });
  });

  it.each(GOAL_KINDS)(
    "parseSimulationForm_%sGoal_sendsOnlyItsFields",
    (kind) => {
      const result = parseGoal({
        kind,
        home_payment: "deposit",
        name: "  Viaje  ",
      });

      expect(sent(result)).toMatchObject({ ok: true });
      expect(sent(result).input).toHaveProperty("goal", {
        kind,
        amount: "15000",
        currency: "EUR",
        target_date: "2030-06-01",
        price_basis: "today",
        ...(kind === "home" && { home_payment: "deposit" }),
        ...(kind === "other" && { name: "Viaje" }),
      });
    },
  );

  it.each([
    [{ kind: "boat" }, "kind"],
    [{ price_basis: "" }, "price_basis"],
    [{ kind: "home" }, "home_payment"],
    [{ kind: "other", name: "   " }, "name"],
    [{ kind: "other", name: "a".repeat(101) }, "name"],
  ])("parseSimulationForm_goal_%j_rejects_%s", (text, field) => {
    expect(parseGoal(text)).toEqual(invalid(field));
  });

  it.each(["", "0", "-1", "1,234", "1234567890123"])(
    "parseSimulationForm_amount_%j_rejected",
    (amount) => {
      expect(parseGoal({ amount })).toEqual(invalid("amount"));
    },
  );

  it("parseSimulationForm_englishAmount_readsThousandsAndCents", () => {
    const result = parseSimulationForm(
      goal({ amount: "999,999,999,999.99" }),
      "en-GB",
      TODAY,
    );

    expect(result).toMatchObject({
      input: { goal: { amount: "999999999999.99" } },
    });
  });

  it.each(["2027-01-01", "2036-12-31"])(
    "parseSimulationForm_targetDate_%s_accepted",
    (target_date) => {
      expect(parseGoal({ target_date }).ok).toBe(true);
    },
  );

  it.each(["", "2026-12-31", "2037-01-01", "2030-02-30"])(
    "parseSimulationForm_targetDate_%j_rejected",
    (target_date) => {
      expect(parseGoal({ target_date })).toEqual(invalid("target_date"));
    },
  );
});

describe("goalDateRange", () => {
  it.each([
    ["2026-12-31", 1, "2027-01-01", "2027-12-31"],
    ["2027-02-15", 1, "2027-03-01", "2028-02-29"],
    ["2026-01-31", 2, "2026-02-01", "2028-01-31"],
  ])("goalDateRange_%s_%i_years_%s_to_%s", (today, horizon, min, max) => {
    expect(goalDateRange(today, horizon)).toEqual({ min, max });
  });
});

describe("monthlySavings", () => {
  it.each([
    ["30000", "18000", "1000.000000"],
    ["12000", "18000", "-500.000000"],
    [null, "18000", null],
    ["30000", null, null],
  ])("monthlySavings_%s_less_%s_is_%s", (net, spending, expected) => {
    expect(monthlySavings(net, spending)).toBe(expected);
  });
});
