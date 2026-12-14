import { describe, expect, it } from "vitest";
import { companyLogo, yahooFinanceUrl } from "./instruments";

describe("yahooFinanceUrl", () => {
  it("prefers the ISIN and falls back to the ticker", () => {
    expect(yahooFinanceUrl({ isin: "US0231351067", symbol: "AMZN" })).toBe(
      "https://finance.yahoo.com/lookup?s=US0231351067",
    );
    expect(yahooFinanceUrl({ isin: null, symbol: "BRK.B" })).toBe(
      "https://finance.yahoo.com/quote/BRK.B",
    );
    expect(yahooFinanceUrl({ isin: null, symbol: null })).toBeUndefined();
  });
});

describe("companyLogo", () => {
  it("refuses ids that are not an ISIN", () => {
    expect(companyLogo("../secret")).toBeUndefined();
    expect(companyLogo(null)).toBeUndefined();
  });
});
