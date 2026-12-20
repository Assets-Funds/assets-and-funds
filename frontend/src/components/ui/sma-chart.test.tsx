import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { mockPriceHistory } from "@/lib/mocks/prices";
import { PRICE_RANGES } from "@/lib/price-ranges";
import { SmaChart } from "./sma-chart";

const NOW = Date.parse("2026-12-11T16:00:00Z");

describe("mock price history", () => {
  it.each(PRICE_RANGES)("ends at the position price over %s", (range) => {
    const h = mockPriceHistory("US0378331005", range, "187.30", "USD", NOW);
    expect(h.points.at(-1)?.close).toBe("187.3000");
    expect(Date.parse(h.points.at(-1)?.at ?? "")).toBe(NOW);
    expect(h.points.length).toBeGreaterThan(20);
  });
  it("is the same on every call", () => {
    expect(mockPriceHistory("X", "1m", "10", "EUR", NOW)).toEqual(
      mockPriceHistory("X", "1m", "10", "EUR", NOW),
    );
  });
});

describe("SmaChart", () => {
  it("prints the last close and the range change in the listing currency and locale", () => {
    const h = mockPriceHistory("IE00BK5BQT80", "1y", "117.70", "EUR", NOW);
    const html = renderToStaticMarkup(
      <SmaChart
        name="Fund"
        symbol="VWCE.DE"
        prices={h.points.map((p) => Number(p.close))}
        times={h.points.map((p) => Date.parse(p.at))}
        currency="EUR"
        locale="es-ES"
        format={(ms) => new Date(ms).toISOString().slice(0, 10)}
        window="último año"
        label="Precio de Fund, último año"
        hiddenLabel="Importe oculto"
      />,
    );
    expect(html).toContain("117");
    expect(html).toContain(",70");
    expect(html).toContain("último año");
    expect(html).toContain('aria-label="Precio de Fund, último año"');
    expect(html).not.toContain("$");
  });

  it("sums the range up in the accessible label", () => {
    const html = renderToStaticMarkup(
      <SmaChart
        prices={[100, 110]}
        times={[NOW - 86_400_000, NOW]}
        currency="EUR"
        locale="es-ES"
        format={String}
        window="1 día"
        label="de {start} a {end}, variación {change}"
        hiddenLabel="Importe oculto"
      />,
    );
    expect(html).toMatch(/de 100,00.€ a 110,00.€, variación \+10,00.%/);
  });

  it("masks every price in privacy mode and keeps the percentage", () => {
    const h = mockPriceHistory("IE00BK5BQT80", "1y", "117.70", "EUR", NOW);
    const html = renderToStaticMarkup(
      <SmaChart
        name="Fund"
        symbol="VWCE.DE"
        prices={h.points.map((p) => Number(p.close))}
        times={h.points.map((p) => Date.parse(p.at))}
        currency="EUR"
        locale="es-ES"
        format={(ms) => new Date(ms).toISOString().slice(0, 10)}
        window="último año"
        label="Precio de Fund, último año"
        hidden
        hiddenLabel="Importe oculto"
      />,
    );
    // the curve's coordinates are numbers too: only the text around it must be masked
    const text = html.replace(/<svg.*<\/svg>/s, "");
    expect(text).not.toMatch(/\d{2,}[.,]\d/);
    expect(html).toContain("Importe oculto");
    expect(html).toContain("%");
  });
});
