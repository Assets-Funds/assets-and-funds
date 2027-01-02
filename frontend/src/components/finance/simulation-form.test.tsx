import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { SimulationResult } from "@/lib/api/generated";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { formatMoney } from "@/lib/format";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import { leakedFigures } from "@/lib/test-privacy";
import {
  changeText,
  initialText,
  SimulationFormView,
  type SimulationView,
} from "./simulation-form";
import { SimulationScenarios } from "./simulation-result";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// the popup is a portal that does not render on the server: a plain select shows the options
vi.mock("@/components/ui/select", () => ({
  Select: ({
    id,
    name,
    options,
    defaultValue,
    "aria-invalid": invalid,
    "aria-describedby": describedBy,
  }: {
    id: string;
    name: string;
    options: { value: string; label: string }[];
    defaultValue: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }) => (
    <select
      id={id}
      name={name}
      defaultValue={defaultValue}
      aria-invalid={invalid}
      aria-describedby={describedBy}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));

const result: SimulationResult = zSimulationResult.parse(fixture);
const median = formatMoney(
  result.projection?.years.at(-1)?.real_p50.amount ?? "",
  "EUR",
  "es-ES",
);
const text = initialText("es-ES");
const goal = { ...text, kind: "car", amount: "987654", name: "Velero" };

const render = (
  view: Partial<SimulationView> & { children?: React.ReactNode } = {},
  { privacy = false, locale = "es-ES" as "es-ES" | "en-GB" } = {},
): string =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es-ES" ? es : en}
      timeZone="UTC"
    >
      <SimulationFormView
        text={text}
        failure={null}
        done={null}
        pending={false}
        ratesOpen={false}
        {...view}
        locale={locale}
        today="2026-12-13"
        privacy={privacy}
        onChange={() => {}}
        onSubmit={() => {}}
        onReset={() => {}}
        onRatesToggle={() => {}}
      />
    </NextIntlClientProvider>,
  );
const renderScenarios = (
  basis: "real" | "nominal",
  {
    locale = "es-ES" as "es-ES" | "en-GB",
    hidden = false,
    change = {} as Partial<SimulationResult>,
  } = {},
): string =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es-ES" ? es : en}
      timeZone="UTC"
    >
      <SimulationScenarios
        result={{ ...result, ...change }}
        final={result.projection!.years.at(-1)!}
        basis={basis}
        locale={locale}
        hidden={hidden}
      />
    </NextIntlClientProvider>,
  );
const tag = (html: string, id: string): string =>
  html.match(new RegExp(`<\\w+[^>]* id="${id}"[^>]*>`))?.[0] ?? "";
const radioValues = (html: string): (string | undefined)[] =>
  [...html.matchAll(/<input type="radio"[^>]*>/g)].map(
    ([input]) => input.match(/value="([^"]*)"/)?.[1],
  );
const done = (change: Partial<SimulationResult> = {}) => ({
  done: { text, result: { ...result, ...change } },
});

describe("SimulationFormView", () => {
  it("render_default_offersTenHorizonsAndNoGoalChosen", () => {
    const html = render();

    expect(
      [...html.matchAll(/<option value="(\d+)"/g)].map((m) => m[1]),
    ).toEqual(["1", "2", "3", "5", "10", "15", "20", "25", "30", "40"]);
    expect(html).toContain('<option value="10" selected="">10 años</option>');
    expect(radioValues(html)).toEqual([
      "none",
      "home",
      "car",
      "savings",
      "other",
    ]);
    expect(html).not.toContain('checked=""');
    expect(html).not.toContain('id="simulation-amount"');
    expect(html).toContain("Supuestos: inflación 2 %, salario 2 %");
    expect(html).toContain("Simular</button>");
  });

  it("render_beforeARun_headsTheFormAndAsksForTheInputs", () => {
    const html = render({ children: <h1>Título</h1> });

    expect(html.indexOf("<h1>Título</h1>")).toBeLessThan(html.indexOf("<form"));
    expect(html).toContain("Elige los datos y pulsa Simular.");
    // the note sits under the button, outside the result column
    expect(html.indexOf("Nada de lo que escribas aquí")).toBeGreaterThan(
      html.indexOf("Simular</button>"),
    );
    expect(html.indexOf("Nada de lo que escribas aquí")).toBeLessThan(
      html.indexOf("</form>"),
    );
  });

  it.each([{ pending: true }, done()])(
    "render_%#_runningOrRun_dropsTheEmptyState",
    (view) => {
      expect(render(view)).not.toContain("Elige los datos y pulsa Simular.");
    },
  );

  it("render_english_usesEnglishLabels", () => {
    const html = render({}, { locale: "en-GB" });

    expect(html).toContain("Assumptions: inflation 2%, salary 2%");
    expect(html).toContain("Simulate</button>");
  });

  it.each([
    ["car", []],
    ["savings", []],
    ["home", ["home_payment"]],
    ["other", ["name"]],
  ])("render_%sGoal_showsItsFields", (kind, extra) => {
    const html = render({ text: { ...text, kind } });

    for (const field of ["amount", "target_date", "price_basis", ...extra])
      expect(tag(html, `simulation-${field}`)).not.toBe("");
    for (const field of ["home_payment", "name"].filter(
      (f) => !extra.includes(f),
    ))
      expect(html).not.toContain(`simulation-${field}`);
    expect(tag(html, "simulation-target_date")).toContain('min="2027-01-01"');
    expect(tag(html, "simulation-target_date")).toContain('max="2036-12-31"');
  });

  it("render_homeGoal_asksWhatTheAmountIsBeforeItsPrices", () => {
    const html = render({ text: { ...text, kind: "home" } });

    expect(html.indexOf("El importe es")).toBeLessThan(
      html.indexOf("En precios de"),
    );
    expect(radioValues(html).slice(5)).toEqual([
      "deposit",
      "full",
      "today",
      "nominal",
    ]);
    // only the goal itself is chosen
    expect(html.match(/checked=""/g)).toHaveLength(1);
  });

  it("render_noGoalChosenAfterRun_keepsResultCurrent", () => {
    const html = render({ ...done(), text: { ...text, kind: "none" } });

    expect(html).toMatch(/<input [^>]*checked="" value="none"/);
    expect(html).not.toContain('id="simulation-amount"');
    expect(html).not.toContain("Has cambiado los datos");
  });

  it("render_invalidFields_linkEachError", () => {
    const html = render({
      text: goal,
      ratesOpen: true,
      failure: { status: "invalid", fields: ["target_date", "inflation"] },
    });

    for (const field of ["target_date", "inflation"]) {
      expect(tag(html, `simulation-${field}`)).toContain('aria-invalid="true"');
      expect(tag(html, `simulation-${field}`)).toContain(
        `aria-describedby="simulation-${field}-error"`,
      );
      expect(html).toContain(`id="simulation-${field}-error"`);
    }
    expect(html).toContain("<details open");
    expect(tag(html, "simulation-inflation")).not.toContain("inputMode");
    expect(html).not.toContain('id="simulation-alert"');
  });

  it("render_rejectionWithoutField_showsAlert", () => {
    const html = render({
      failure: { status: "invalid", fields: ["form", "name"] },
    });

    expect(html).toContain("No se han aceptado los datos");
  });

  const rejectedGoal = (
    kind: string,
    fields: ("form" | "amount" | "target_date" | "home_payment" | "name")[],
  ): SimulationView => ({
    text: { ...goal, kind },
    failure: { status: "invalid", fields },
    done: null,
    pending: false,
    ratesOpen: false,
  });

  it.each([
    ["home", "car", ["home_payment"]],
    ["home", "car", ["amount", "home_payment"]],
    ["car", "", ["amount", "target_date"]],
    ["other", "", ["name"]],
  ] as const)(
    "changeText_%sTo%sGoalAfterRejection_showsNoError",
    (from, to, fields) => {
      const view = rejectedGoal(from, [...fields]);

      const html = render(changeText(view, "kind", to));

      expect(html).not.toContain('id="simulation-alert"');
      expect(html).not.toContain('aria-invalid="true"');
    },
  );

  it("changeText_goalChangeAfterRejectionWithoutField_keepsAlert", () => {
    const view = rejectedGoal("other", ["form", "name"]);

    const html = render(changeText(view, "kind", "car"));

    expect(html).toContain('id="simulation-alert"');
  });

  it("render_pending_disablesFormAndAnnouncesIt", () => {
    const html = render({ pending: true });

    expect(html).toContain('<fieldset disabled="" aria-busy="true"');
    expect(html).toContain("puede tardar hasta un minuto");
    expect(html).toContain("Simulando…</button>");
  });

  it.each([
    ["timeout", "ha tardado demasiado"],
    ["failed", "No se ha podido simular"],
  ] as const)("render_%s_keepsInputsAndOffersRetry", (status, message) => {
    const html = render({ text: goal, failure: { status }, ...done() });

    expect(html).toContain(message);
    expect(html).toContain("Reintentar</button>");
    expect(html).toContain('value="987654"');
    expect(html).toContain('id="simulation-result"');
  });

  it("render_success_showsTodaysEurosByDefaultAndDate", () => {
    const html = render(done());

    expect(html).toContain("Patrimonio dentro de 40 años");
    expect(html).toContain("En diciembre de 2066, en euros de hoy.");
    expect(html).toMatch(/<input [^>]*checked="" value="real"/);
    expect(html.indexOf("Euros de hoy")).toBeGreaterThan(
      html.indexOf('id="simulation-result"'),
    );
    expect(html).toContain("Datos a 13 dic 2026, 7:00");
    expect(html).toContain(median);
    expect(html).not.toContain("Has cambiado los datos");
    expect(html).not.toContain("No se ha restado toda la deuda");
  });

  it.each([
    ["es-ES", "En marzo de 2066, en euros de hoy."],
    ["en-GB", "In March 2066, in today’s euros."],
  ] as const)("render_marchAsOf_%s_datesTheFiguresInMarch", (locale, note) => {
    const html = render(done({ as_of: "2026-03-15T06:00:00Z" }), { locale });

    expect(html).toContain(note);
  });

  it.each([
    ["es-ES", "car", "Estas cifras no incluyen la compra del objetivo."],
    ["en-GB", "home", "These figures do not include the goal purchase."],
  ] as const)(
    "render_%s_%sGoal_saysThePurchaseIsLeftOut",
    (locale, kind, note) => {
      const html = render(
        { done: { text: { ...text, kind }, result } },
        { locale },
      );

      expect(html).toContain(note);
    },
  );

  it.each([
    ["savings", result.projection],
    ["", { ...result.projection!, goal: null }],
  ])("render_%sGoalRun_hasNoPurchaseNote", (kind, projection) => {
    const run = { ...text, kind };

    const html = render({
      done: { text: run, result: { ...result, projection } },
    });

    expect(html).not.toContain("la compra del objetivo");
  });

  it("render_lateUtcAsOf_showsTheMadridDay", () => {
    const html = render(done({ as_of: "2026-12-13T23:30:00Z" }));

    expect(html).toContain("Datos a 14 dic 2026, 0:30");
  });

  it("render_editedAfterRun_marksResultAsOutdated", () => {
    const html = render({ ...done(), text: { ...text, horizon: "20" } });

    expect(html).toContain("Has cambiado los datos: vuelve a simular.");
    expect(html).toContain('id="simulation-result"');
  });

  it.each([
    ["", { amount: "5000" }],
    ["car", { home_payment: "100", name: "Velero" }],
  ])("render_editedHiddenFieldsOf%sGoal_keepsResultCurrent", (kind, hidden) => {
    const run = { ...text, kind };

    const html = render({
      done: { text: run, result },
      text: { ...run, ...hidden },
    });

    expect(html).not.toContain("Has cambiado los datos");
  });

  it("render_goalChosenAfterRun_marksResultAsOutdated", () => {
    const html = render({ ...done(), text: { ...text, kind: "car" } });

    expect(html).toContain("Has cambiado los datos");
  });

  it("render_incompleteDebt_saysSo", () => {
    const html = render(
      done({ coverage: { ...result.coverage, debt_complete: false } }),
    );

    expect(html).toContain("No se ha restado toda la deuda");
  });

  it.each([
    [["missing-income"], ["ingresos"]],
    [
      ["missing-income", "missing-expense"],
      ["ingresos", "gastos"],
    ],
    [["missing-expense", "empty-portfolio"], ["gastos"]],
    [["empty-portfolio"], []],
  ] as const)(
    "render_noProjectionFor_%j_namesWhatIsMissing",
    (codes, anchors) => {
      const issues = codes.map((code) => ({
        area: "cash-flow" as const,
        code,
        blocking: true,
        subject: null,
      }));

      const html = render(done({ projection: null, issues }));

      expect(html).toContain("Faltan datos</h2>");
      expect(
        [...html.matchAll(/href="\/perfil#(\w+)"/g)].map((m) => m[1]),
      ).toEqual(anchors);
    },
  );

  it.each(
    (["es-ES", "en-GB"] as const).flatMap((locale) =>
      (["real", "nominal"] as const).map((basis) => [locale, basis] as const),
    ),
  )("scenarios_%s_%s_matchTheLastYearOfTheResult", (locale, basis) => {
    const final = result.projection!.years.at(-1)!;
    const prefix = basis === "real" ? "real_" : "";

    const html = renderScenarios(basis, { locale });

    for (const key of ["p10", "p50", "p90"] as const)
      expect(html).toContain(
        formatMoney(final[`${prefix}${key}`].amount, "EUR", locale),
      );
    expect(html).toContain("2066");
    expect(html).toContain(locale === "es-ES" ? "78 años" : "78 years");
  });

  it("scenarios_noAge_linkToTheProfile", () => {
    const html = renderScenarios("real", { change: { opening_age: null } });

    expect(html).toContain('href="/perfil#datos-personales"');
  });

  it("leakedFigures_shownResult_findsAmountsAndAge", () => {
    const leaked = leakedFigures(renderScenarios("real"), result, "es-ES");

    expect(leaked).toEqual(expect.arrayContaining([median, "78"]));
  });

  it.each(["es-ES", "en-GB"] as const)(
    "render_privacy_%s_leaksNoAmountOrAge",
    (locale) => {
      const private_ = { ...result, opening_age: 47 };

      const html = [
        render({ done: { text, result: private_ } }, { privacy: true, locale }),
        ...(["real", "nominal"] as const).map((basis) =>
          renderScenarios(basis, { locale, hidden: true, change: private_ }),
        ),
      ].join("");

      expect(leakedFigures(html, private_, locale)).toEqual([]);
    },
  );

  it.each(["home", "other"])(
    "render_privacy%sGoal_hasNoAmountNameOrResult",
    (kind) => {
      const private_ = { ...goal, kind };

      const html = render(
        { text: private_, done: { text: private_, result } },
        { privacy: true },
      );

      expect(html).not.toContain("987654");
      expect(html).not.toContain("Velero");
      expect(html).not.toContain(median);
      expect(html).toContain("Muestra los valores para editarlo.");
      expect(html).toContain("Importe oculto");
      expect(tag(html, "simulation-horizon")).not.toBe("");
      expect(html).toContain("Inflación (% al año)");
    },
  );

  it("render_privacyInvalidAmount_keepsErrorOnMask", () => {
    const html = render(
      { text: goal, failure: { status: "invalid", fields: ["amount"] } },
      { privacy: true },
    );

    expect(tag(html, "simulation-amount")).toContain("data-invalid-field");
    expect(tag(html, "simulation-amount")).toContain(
      "simulation-amount-hint simulation-amount-error",
    );
  });
});

describe("simulation messages", () => {
  const keys = (node: object, path = ""): string[] =>
    Object.entries(node).flatMap(([key, value]) =>
      typeof value === "string"
        ? [`${path}${key}`]
        : keys(value, `${path}${key}.`),
    );

  it("messages_bothLocales_haveTheSameKeys", () => {
    expect(keys(en.simulation)).toEqual(keys(es.simulation));
  });
});
