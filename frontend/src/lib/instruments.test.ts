import { describe, expect, it } from "vitest";
import {
  companyLogo,
  providerInstrumentUrl,
  yahooFinanceUrl,
} from "./instruments";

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

describe("providerInstrumentUrl", () => {
  const fund = { isin: "IE00BYX5NX33", symbol: null, kind: "fund" } as const;
  const stock = {
    isin: "US0378331005",
    symbol: "AAPL_US_EQ",
    kind: "stock",
  } as const;

  it("searches MyInvestor funds by ISIN", () => {
    expect(providerInstrumentUrl("myinvestor", fund)).toBe(
      "https://myinvestor.es/inversion/fondos-inversion/buscador/?name=IE00BYX5NX33",
    );
    expect(
      providerInstrumentUrl("myinvestor", { ...fund, isin: null }),
    ).toBeUndefined();
    // the search only lists funds
    expect(providerInstrumentUrl("myinvestor", stock)).toBeUndefined();
  });

  it("links US listings at Trading 212, in both id spellings", () => {
    const url = "https://www.trading212.com/trading-instruments/invest/AAPL.US";
    expect(providerInstrumentUrl("trading212", stock)).toBe(url);
    expect(providerInstrumentUrl("trading-212", stock)).toBe(url);
  });

  it("does not guess other markets or providers", () => {
    for (const symbol of ["VWCEd_EQ", "AAPL", null])
      expect(
        providerInstrumentUrl("trading212", { ...stock, symbol }),
      ).toBeUndefined();
    expect(providerInstrumentUrl("revolut", stock)).toBeUndefined();
  });
});

describe("companyLogo", () => {
  it("refuses ids that are not an ISIN", () => {
    expect(companyLogo("../secret")).toBeUndefined();
    expect(companyLogo(null)).toBeUndefined();
  });
});
