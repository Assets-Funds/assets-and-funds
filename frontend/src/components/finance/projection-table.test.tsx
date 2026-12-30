import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { SimulationResult } from "@/lib/api/generated";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { formatMoney, type Locale } from "@/lib/format";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import type { PriceBasis } from "@/lib/projection";
import { leakedFigures } from "@/lib/test-privacy";
import { ProjectionTable } from "./projection-table";

const result: SimulationResult = {
  ...zSimulationResult.parse(fixture),
  // no row offset reaches it, so an age found in the page is an age
  opening_age: 47,
};
const years = result.projection!.years;

function render({
  locale = "es-ES" as Locale,
  basis = "real" as PriceBasis,
  hidden = false,
  openingAge = result.opening_age,
} = {}): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es-ES" ? es : en}
      timeZone="UTC"
    >
      <ProjectionTable
        years={years}
        asOf={result.as_of}
        openingAge={openingAge}
        basis={basis}
        locale={locale}
        hidden={hidden}
      />
    </NextIntlClientProvider>,
  );
}

const rows = (html: string): string[] =>
  html
    .match(/<tbody[^>]*>(.*)<\/tbody>/)![1]!
    .split("</tr>")
    .slice(0, -1);

describe("ProjectionTable", () => {
  it.each(
    (["es-ES", "en-GB"] as const).flatMap((locale) =>
      (["real", "nominal"] as const).map((basis) => [locale, basis] as const),
    ),
  )("rows_%s_%s_matchEveryYearOfTheResult", (locale, basis) => {
    const prefix = basis === "real" ? "real_" : "";

    const body = rows(render({ locale, basis }));

    expect(body).toHaveLength(result.horizon + 1);
    body.forEach((row, i) => {
      for (const key of ["p10", "p50", "p90"] as const)
        expect(row).toContain(
          formatMoney(years[i]![`${prefix}${key}`].amount, "EUR", locale),
        );
    });
  });

  it("table_isClosedWithScopedHeadersAndAFocusableScroll", () => {
    const html = render();

    expect(html).toMatch(/^<details><summary[^>]*>Ver tabla anual</);
    expect(html).toMatch(/role="region"[^>]*tabindex="0"/);
    expect(html).toContain("cada año termina en diciembre");
    expect(html.match(/scope="col"/g)).toHaveLength(5);
    expect(html.match(/scope="row"/g)).toHaveLength(result.horizon + 1);
    expect(rows(html)[0]).toContain("Hoy, según tus datos");
    expect(rows(html)[1]).toContain("2027 · año 1");
  });

  it("caption_namesTheTableAndStaysOutsideTheScrollerSoItWraps", () => {
    const html = render();

    const id = html.match(/<table aria-labelledby="([^"]+)"/)![1]!;
    expect(html.indexOf(`<p id="${id}"`)).toBeGreaterThan(-1);
    expect(html.indexOf(`<p id="${id}"`)).toBeLessThan(
      html.indexOf('role="region"'),
    );
    expect(html).not.toContain("<caption");
  });

  it("table_noAge_hasNoAgeColumn", () => {
    const html = render({ openingAge: null });

    expect(html.match(/scope="col"/g)).toHaveLength(4);
    expect(html).not.toContain(">Edad<");
  });

  it.each(["es-ES", "en-GB"] as const)(
    "privacy_%s_leaksNoAmountOrAge",
    (locale) => {
      const html = (["real", "nominal"] as const)
        .map((basis) => render({ locale, basis, hidden: true }))
        .join("");

      expect(leakedFigures(html, result, locale)).toEqual([]);
      expect(html).not.toMatch(/>(4[7-9]|[5-8]\d)</);
    },
  );
});
