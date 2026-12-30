import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { SimulationResult } from "@/lib/api/generated";
import {
  zSimulationIssue,
  zSimulationResult,
} from "@/lib/api/generated/zod.gen";
import type { Locale } from "@/lib/format";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import { leakedFigures } from "@/lib/test-privacy";
import {
  initialText,
  SimulationFormView,
  type SimulationView,
} from "./simulation-form";
import { MissingData, SimulationNotes } from "./simulation-notes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const result: SimulationResult = {
  ...zSimulationResult.parse(fixture),
  opening_age: 47,
};
const text = initialText("es-ES");
const codes = zSimulationIssue.shape.code.options;
type Code = (typeof codes)[number];

const issue = (code: Code, blocking = false) => ({
  area: "portfolio" as const,
  code,
  blocking,
  subject: "ISIN-PRIVADO",
});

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

const form = (view: Partial<SimulationView>, privacy = false): string =>
  inLocale(
    "es-ES",
    <SimulationFormView
      text={text}
      failure={null}
      done={{ text, result }}
      pending={false}
      ratesOpen={false}
      {...view}
      locale="es-ES"
      today="2026-12-13"
      privacy={privacy}
      onChange={() => {}}
      onSubmit={() => {}}
      onReset={() => {}}
      onRatesToggle={() => {}}
    />,
  );

describe("simulation notes", () => {
  it.each(
    (["es-ES", "en-GB"] as const).flatMap((locale) =>
      codes.map((code) => [locale, code] as const),
    ),
  )("issue_%s_%s_hasAMessageAndNoSubject", (locale, code) => {
    const messages = (locale === "es-ES" ? es : en).simulation.notes.issues;

    const html = inLocale(
      locale,
      <MissingData issues={[issue(code, true), issue(code, true)]} />,
    );

    expect(messages[code]).toBeTruthy();
    expect(html.match(/<li>/g)).toHaveLength(1);
    expect(html).not.toContain("ISIN-PRIVADO");
    expect(html).not.toContain("simulation.notes");
  });

  it.each([
    ["missing-income", 'href="/perfil#ingresos"'],
    ["missing-expense", 'href="/perfil#gastos"'],
    ["unknown-principal", 'href="/perfil#prestamos"'],
    ["empty-portfolio", 'href="/cartera"'],
    ["empty-portfolio", "importar o sincronizar"],
    ["stale-connection", "aaf sync"],
    ["stale-price", "aaf sync"],
    ["stale-series", "simular de nuevo dentro de unos minutos"],
    ["missing-prices", "simular de nuevo dentro de unos minutos"],
    ["missing-fx", "simular de nuevo dentro de unos minutos"],
    ["missing-source", "aaf prices map ISIN SÍMBOLO"],
  ] as const)("gap_%s_offers_%s", (code, action) => {
    expect(
      inLocale("es-ES", <MissingData issues={[issue(code, true)]} />),
    ).toContain(action);
  });

  it.each([
    "stale-series",
    "missing-source",
    "missing-prices",
    "missing-fx",
  ] as const)("gap_%s_pointsToNoScreenNorSync", (code) => {
    const html = inLocale(
      "es-ES",
      <MissingData issues={[issue(code, true)]} />,
    );

    expect(html).not.toContain("href=");
    expect(html).not.toContain("aaf sync");
  });

  it("gap_shortHistory_isOnlyExplained", () => {
    const html = inLocale(
      "es-ES",
      <MissingData issues={[issue("short-series", true)]} />,
    );

    expect(html).not.toContain("href=");
    expect(html).not.toContain("aaf sync");
  });

  it("details_listTheAssumptionsCoverageAndWarnings", () => {
    const html = inLocale(
      "es-ES",
      <SimulationNotes
        result={{ ...result, issues: [issue("stale-price")] }}
        run={text}
        locale="es-ES"
      />,
    );

    expect(html).toMatch(/^<details><summary[^>]*>Supuestos y límites</);
    for (const shown of [
      "Inflación: 2 % al año",
      "Subida salarial: 2 % al año",
      "de diciembre de 2006 a noviembre de 2026 (240 meses)",
      "sin historia utilizable: 0,00",
      "10.000",
      "no garantizan rentabilidades futuras",
      "aaf sync",
    ])
      expect(html).toContain(shown);
  });

  it("result_warnings_areCountedOncePerCode", () => {
    const issues = [
      issue("stale-price"),
      issue("stale-price"),
      issue("proxy-used"),
    ];

    const html = form({ done: { text, result: { ...result, issues } } });

    expect(html).toContain("2 avisos sobre los datos");
  });

  it("result_editedAfterRun_keepsTheAssumptionsOfTheRunAndOffersToRunAgain", () => {
    const html = form({
      done: { text: { ...text, inflation: "3" }, result },
      text: { ...text, inflation: "9" },
    });

    expect(html).toContain("Inflación: 3 % al año");
    expect(html).not.toContain("Inflación: 9 %");
    expect(html).toContain("Volver a simular</button>");
    expect(html).not.toContain("simulación anterior");
  });

  it("result_pending_disablesRunningAgain", () => {
    const html = form({ text: { ...text, horizon: "20" }, pending: true });

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Volver a simular</);
  });

  it.each(["timeout", "failed"] as const)(
    "result_%s_offersRetryAndSaysItIsThePreviousRun",
    (status) => {
      const html = form({ failure: { status } });

      expect(html).toContain("Reintentar</button>");
      expect(html).toContain("simulación anterior");
    },
  );

  it("result_privacy_leaksNoFigure", () => {
    const html = form(
      { done: { text, result: { ...result, issues: [issue("stale-price")] } } },
      true,
    );

    expect(leakedFigures(html, result, "es-ES")).toEqual([]);
    expect(html).not.toContain("ISIN-PRIVADO");
  });
});
