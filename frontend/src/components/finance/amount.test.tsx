import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Amount } from "./amount";
import { Delta } from "./delta";

const money = { amount: "1234.50", currency: "EUR" };

describe("privacy mode", () => {
  it("shows the amount normally", () => {
    expect(
      renderToStaticMarkup(<Amount value={money} locale="en-GB" />),
    ).toContain("€1,234.50");
  });
  it("leaves no figure in the markup when hidden, but keeps percentages", () => {
    const html = renderToStaticMarkup(
      <>
        <Amount value={money} locale="en-GB" hidden />
        <Delta
          gain={{ amount: money, percent: "0.05" }}
          locale="en-GB"
          hidden
        />
      </>,
    );
    expect(html).not.toMatch(/1,234/);
    expect(html).toContain("••••");
    expect(html).toContain("5.00%");
  });
});
