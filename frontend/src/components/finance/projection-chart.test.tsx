import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { SimulationResult, SimulationYear } from "@/lib/api/generated";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { formatMoney, type Locale } from "@/lib/format";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import { leakedFigures } from "@/lib/test-privacy";
import { ProjectionChart, YearDetails } from "./projection-chart";

const result: SimulationResult = zSimulationResult.parse(fixture);
const years = result.projection!.years;

type Options = {
  series?: readonly SimulationYear[];
  locale?: Locale;
  hidden?: boolean;
  asOf?: string;
  index?: number;
  goalMonth?: string;
};

function render({
  series = years,
  locale = "es-ES",
  hidden = false,
  asOf = result.as_of,
  index,
  goalMonth,
}: Options = {}): string {
  const props = {
    years: series,
    asOf,
    openingAge: 38,
    basis: "real" as const,
    locale,
    hidden,
  };
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es-ES" ? es : en}
      timeZone="UTC"
    >
      {index === undefined ? (
        <ProjectionChart {...props} goalMonth={goalMonth} />
      ) : (
        <YearDetails {...props} index={index} />
      )}
    </NextIntlClientProvider>,
  );
}

/** A series with the same made-up P10, P50 and P90 offsets in every year. */
const series = (mids: readonly number[], spread = 0): SimulationYear[] =>
  mids.map((mid, year) => {
    const money = (v: number) => ({ amount: v.toFixed(2), currency: "EUR" });
    return {
      year,
      p10: money(mid - spread),
      p50: money(mid),
      p90: money(mid + spread),
      real_p10: money(mid - spread),
      real_p50: money(mid),
      real_p90: money(mid + spread),
      shortfall_share: "0",
      price_index: "1",
    };
  });

const labelYs = (html: string): number[] =>
  [...html.matchAll(/data-label="P\d+" x="[\d.]+" y="([-\d.]+)"/g)].map((m) =>
    Number(m[1]),
  );
const yearTicks = (html: string): string[] =>
  [...html.matchAll(/data-year-tick[^>]*>(\d+)</g)].map((m) => m[1] ?? "");

describe("ProjectionChart", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  it.each([
    ["fixture", years],
    ["flat", series([1000, 1000, 1000])],
    ["negative", series([-5000, -6000, -7000], 100)],
    ["zero-crossing", series([-1000, 0, 1000], 500)],
    ["flat zero", series([0, 0])],
  ])("labels_%sSeries_neverOverlapOrLeaveThePlot", (_, data) => {
    const html = render({ series: data });

    const [p90, p50, p10] = labelYs(html);
    expect(p50! - p90!).toBeGreaterThanOrEqual(14);
    expect(p10! - p50!).toBeGreaterThanOrEqual(14);
    expect(html).not.toContain("NaN");
  });

  it.each([
    [1, ["2026", "2027"]],
    [2, ["2026", "2027", "2028"]],
    [3, ["2026", "2027", "2028", "2029"]],
    [40, ["2026", "2034", "2042", "2050", "2058", "2066"]],
  ])("yearAxis_horizon%i_hasWholeYearsOnce", (horizon, expected) => {
    const html = render({ series: years.slice(0, horizon + 1) });

    expect(yearTicks(html)).toEqual(expected);
  });

  it("yearAxis_twoTimeZones_showsTheSameYears", () => {
    const asOf = "2026-12-31T23:00:00Z";
    process.env.TZ = "Pacific/Kiritimati";
    const east = yearTicks(render({ asOf }));
    process.env.TZ = "Pacific/Pago_Pago";

    expect(yearTicks(render({ asOf }))).toEqual(east);
    expect(east[0]).toBe("2026");
  });

  it.each([
    [series([-1000, 1000]), true],
    [series([1000, 2000]), false],
  ])("zeroLine_appearsOnlyWhenTheDomainCrossesZero_%#", (data, expected) => {
    expect(render({ series: data }).includes("data-zero")).toBe(expected);
  });

  it("todayLabel_hasAHaloOverTheLines", () => {
    expect(render()).toMatch(
      /<text[^>]*stroke="var\(--background\)"[^>]*paint-order="stroke"[^>]*>Hoy<\/text>/,
    );
  });

  it("lines_useOneColourAndThreeStyles", () => {
    const lines = [...render().matchAll(/<path data-series="P\d+"[^>]*>/g)].map(
      (m) => m[0],
    );

    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).toContain('stroke="var(--chart-1)"');
    expect(
      new Set(lines.map((l) => l.match(/stroke-dasharray="([^"]+)"/)?.[1]))
        .size,
    ).toBe(3);
  });

  it.each([
    ["es-ES", "Objetivo · dic 2029", "El objetivo es en diciembre de 2029."],
    ["en-GB", "Goal · Dec 2029", "The goal is in December 2029."],
  ] as const)("goalMonth_%s_isMarkedAndNamed", (locale, label, sentence) => {
    const html = render({ locale, goalMonth: "2029-12-01", hidden: true });

    expect(html).toContain(`>${label}</text>`);
    expect(html.match(/aria-label="([^"]+)"/)![1]).toContain(sentence);
  });

  it.each([
    ["2029-12-01", "start", 6],
    ["2056-12-01", "end", -6],
  ])("goalMonth_%s_labelAnchorsAt%s", (goalMonth, anchor, offset) => {
    const html = render({ asOf: "2026-12-13T07:00:00Z", goalMonth });

    const [, line, x, at] = html.match(
      /data-goal="true"><line x1="([\d.]+)"[^>]*><\/line><text x="([\d.]+)" y="-8" text-anchor="(\w+)"/,
    )!;
    expect(at).toBe(anchor);
    expect(Number(x) - Number(line)).toBeCloseTo(offset);
  });

  it("goalMonth_absent_drawsNoMark", () => {
    const html = render();

    expect(html).not.toContain("data-goal");
    expect(html).not.toContain("El objetivo es en");
  });

  it("band_lowerEdge_isTheP10CurveBackwards", () => {
    const html = render();

    const low = html.match(/data-series="P10" d="([^"]+)"/)![1]!;
    const band = html.match(/<path d="([^"]+Z)"/)![1]!;
    const edge = band.slice(band.indexOf("L"), -1);
    const points = (d: string): string[] =>
      [...d.matchAll(/-?[\d.]+ -?[\d.]+/g)].map((m) => m[0]);
    expect(points(edge)).toEqual(points(low).reverse());
  });

  it.each(["es-ES", "en-GB"] as const)(
    "summary_%s_isTheAccessibleNameAndScreenReaderText",
    (locale) => {
      const html = render({ locale });

      const name = html.match(/aria-label="([^"]+)"/)![1]!;
      expect(html).toContain(`<p class="sr-only">${name}</p>`);
      for (const amount of [
        years[0]!.real_p50,
        years.at(-1)!.real_p10,
        years.at(-1)!.real_p50,
        years.at(-1)!.real_p90,
      ])
        expect(name).toContain(formatMoney(amount.amount, "EUR", locale));
      expect(name).toContain(
        locale === "es-ES" ? "euros de hoy" : "today’s euros",
      );
      expect(html).toContain('width="100%"');
      expect(html).not.toMatch(/ id="/);
    },
  );

  it.each([
    [0, "Hoy, según tus datos", "38 años"],
    [1, "Simulado", "39 años"],
  ])("yearDetails_year%i_saysWhetherItIsObserved", (index, status, age) => {
    const html = render({ index });

    expect(html).toContain(status);
    expect(html).toContain(age);
    for (const key of ["real_p10", "real_p50", "real_p90"] as const)
      expect(html).toContain(
        formatMoney(years[index]![key].amount, "EUR", "es-ES"),
      );
  });

  it.each(["es-ES", "en-GB"] as const)(
    "privacy_%s_keepsTheShapeAndLeaksNoFigure",
    (locale) => {
      const chart = render({ locale, hidden: true });
      const html = chart + render({ locale, hidden: true, index: 40 });

      expect(leakedFigures(html, result, locale)).toEqual([]);
      expect(chart).not.toContain("€");
      expect(chart.match(/data-series=/g)).toHaveLength(3);
    },
  );
});
