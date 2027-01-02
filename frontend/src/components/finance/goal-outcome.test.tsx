import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type {
  SimulationGoalOutcome,
  SimulationResult,
} from "@/lib/api/generated";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { formatMoney, type Locale } from "@/lib/format";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import type { PriceBasis } from "@/lib/projection";
import { leakedFigures } from "@/lib/test-privacy";
import { GoalOutcome } from "./goal-outcome";
import { initialText, SimulationFormView } from "./simulation-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const result: SimulationResult = {
  ...zSimulationResult.parse(fixture),
  opening_age: 47,
};
const goal = result.projection!.goal!;

const inLocale = (locale: Locale, node: React.ReactNode): string =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es-ES" ? es : en}
      timeZone="UTC"
    >
      {node}
    </NextIntlClientProvider>,
  );

function render({
  locale = "es-ES" as Locale,
  kind = "car",
  homePayment = undefined as string | undefined,
  basis = "real" as PriceBasis,
  hidden = false,
  change = {} as Partial<SimulationGoalOutcome>,
  asOf = result.as_of,
} = {}): string {
  return inLocale(
    locale,
    <GoalOutcome
      goal={{ ...goal, ...change }}
      kind={kind}
      homePayment={homePayment}
      asOf={asOf}
      basis={basis}
      locale={locale}
      hidden={hidden}
    />,
  );
}

describe("GoalOutcome", () => {
  it.each(
    (["es-ES", "en-GB"] as const).flatMap((locale) =>
      (["real", "nominal"] as const).map((basis) => [locale, basis] as const),
    ),
  )("comparison_%s_%s_followsTheBasisAtTheHorizon", (locale, basis) => {
    const prefix = basis === "real" ? "real_" : "";

    const html = render({ locale, basis });

    for (const series of [goal.baseline_available, goal.available])
      for (const key of ["p10", "p50", "p90"] as const)
        expect(html).toContain(
          formatMoney(series.at(-1)![`${prefix}${key}`].amount, "EUR", locale),
        );
    // price and shortfall stay in the money of the goal month
    for (const money of [goal.price, goal.median_shortfall!])
      expect(html).toContain(formatMoney(money.amount, "EUR", locale));
  });

  it.each(["car", "home", "other"])(
    "%sGoal_saysWhoBuysAndComparesBothSeries",
    (kind) => {
      const html = render({ kind });

      expect(html).toMatch(/Alcanzas el objetivo en el <strong[^>]*>34,49/);
      expect(html).toContain("en euros de diciembre de 2029");
      expect(html).toContain("Falta si no se alcanza (mediana)");
      expect(html).toContain("solo se compra en las simulaciones");
      expect(html).toContain("Sin el objetivo");
      expect(html).toContain("Con el objetivo");
      expect(html).toContain("antes de restar deudas");
    },
  );

  it("comparison_rows_areTheScenariosByWithoutAndWith", () => {
    const html = render();

    expect(
      [...html.matchAll(/<th[^>]*scope="col"[^>]*>([^<]*)</g)].map((m) => m[1]),
    ).toEqual(["Escenario", "Sin el objetivo", "Con el objetivo"]);
    expect(
      [...html.matchAll(/<th[^>]*scope="row"[^>]*>([^<]*)</g)].map((m) => m[1]),
    ).toEqual(["Desfavorable (P10)", "Central (P50)", "Favorable (P90)"]);
  });

  it("bar_drawsTheShareAndIsHiddenFromScreenReaders", () => {
    const html = render({ change: { success_share: "0.3449" } });

    expect(html).toMatch(
      /<div aria-hidden="true"[^>]*><div [^>]*width:calc\(0\.3449 \* 100%\)/,
    );
  });

  it("savingsGoal_replacesTheComparisonWithASentence", () => {
    const html = render({ kind: "savings" });

    expect(html).toContain("Ahorrar no cambia la proyección");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("solo se compra");
  });

  it("caption_marchAsOf_datesTheMoneyInMarch", () => {
    const html = render({ asOf: "2026-03-15T06:00:00Z" });

    expect(html).toContain("Dinero disponible en marzo de 2066,");
  });

  it.each([
    ["es-ES", "car", "", "Precio:"],
    ["es-ES", "home", "full", "Precio:"],
    ["es-ES", "home", "deposit", "Entrada:"],
    ["en-GB", "home", "deposit", "Deposit:"],
    ["es-ES", "car", "deposit", "Precio:"],
    ["es-ES", "savings", "", "Importe:"],
    ["en-GB", "savings", "", "Amount:"],
  ] as const)(
    "amount_%s_%sGoal_%s_isLabelled%s",
    (locale, kind, homePayment, label) => {
      const html = render({ locale, kind, homePayment });

      expect(html).toContain(`>${label.slice(0, -1)}</dt>`);
    },
  );

  it("english_usesEnglishSentences", () => {
    const html = render({ locale: "en-GB" });

    expect(html).toMatch(/You reach the goal in <strong[^>]*>34\.49%/);
    expect(html).toContain("December 2029 euros");
  });

  it.each([
    ["0", goal.median_shortfall, "0,00"],
    ["1", null, "100,00"],
  ])("share%s_isStatedInWords", (success_share, median_shortfall, share) => {
    const html = render({ change: { success_share, median_shortfall } });

    expect(html).toMatch(new RegExp(`en el <strong[^>]*>${share}`));
    expect(html.includes("Se alcanza en todas las simulaciones")).toBe(
      median_shortfall === null,
    );
    expect(html.includes("Falta si no")).toBe(median_shortfall !== null);
  });

  it.each(["es-ES", "en-GB"] as const)("privacy_%s_leaksNoAmount", (locale) => {
    const html = (["real", "nominal"] as const)
      .map((basis) => render({ locale, basis, hidden: true }))
      .join("");

    expect(leakedFigures(html, result, locale)).toEqual([]);
    expect(html).not.toContain("NaN");
  });

  it("result_depositRun_labelsTheAmountAsTheDeposit", () => {
    const text = initialText("es-ES");
    const run = { ...text, kind: "home", home_payment: "deposit" };

    const html = inLocale(
      "es-ES",
      <SimulationFormView
        text={run}
        failure={null}
        done={{ text: run, result }}
        pending={false}
        ratesOpen={false}
        locale="es-ES"
        today="2026-12-13"
        privacy={false}
        onChange={() => {}}
        onSubmit={() => {}}
        onReset={() => {}}
        onRatesToggle={() => {}}
      />,
    );

    expect(html).toContain(">Entrada</dt>");
  });

  it("result_neverShowsTheGoalName", () => {
    const text = initialText("es-ES");

    const html = inLocale(
      "es-ES",
      <SimulationFormView
        text={text}
        failure={null}
        done={{ text: { ...text, kind: "other", name: "Velero" }, result }}
        pending={false}
        ratesOpen={false}
        locale="es-ES"
        today="2026-12-13"
        privacy={false}
        onChange={() => {}}
        onSubmit={() => {}}
        onReset={() => {}}
        onRatesToggle={() => {}}
      />,
    );

    expect(html).toContain("Tu objetivo");
    expect(html).not.toContain("Velero");
  });
});
