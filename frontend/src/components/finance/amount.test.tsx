import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Amount, Masked } from "./amount";
import { Delta } from "./delta";

const money = { amount: "1234.50", currency: "EUR" };
const label = "Hidden amount";

describe("privacy mode", () => {
  it("shows the amount normally", () => {
    expect(
      renderToStaticMarkup(
        <Amount value={money} locale="en-GB" hiddenLabel={label} />,
      ),
    ).toContain("€1,234.50");
  });
  it("shows squares followed by the currency, never the real one", () => {
    const html = renderToStaticMarkup(
      <>
        <Amount value={money} locale="en-GB" hidden hiddenLabel={label} />
        <Delta
          gain={{ amount: money, percent: "0.05" }}
          locale="en-GB"
          hidden
          hiddenLabel={label}
        />
      </>,
    );
    expect(html).not.toMatch(/1,234/);
    expect(html).toContain(
      '<span aria-hidden="true" class="tracking-widest select-none">▪▪▪▪▪</span>',
    );
    expect(html).toContain(" €");
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain("5.00%");
  });
  it("shows bare squares (quantities) without a currency", () => {
    const html = renderToStaticMarkup(<Masked filler="▪▪▪▪▪" label={label} />);
    expect(html).toContain("▪▪▪▪▪");
    expect(html).not.toContain("€");
  });
});
